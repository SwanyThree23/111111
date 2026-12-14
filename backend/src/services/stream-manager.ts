import ffmpeg from 'fluent-ffmpeg';
import { prisma } from '../server';
import { broadcastMetrics, broadcastStreamStatus } from '../websocket';
import { notificationsQueue } from '../workers';
import { decryptKey } from '../utils/encrypt';
import { logger } from '../config/logger';

interface ActiveStream {
  command: ffmpeg.FfmpegCommand;
  startedAt: Date;
}

class StreamManager {
  private activeStreams = new Map<string, ActiveStream>();

  async startStream(streamId: string): Promise<void> {
    if (this.activeStreams.has(streamId)) {
      throw new Error('Stream is already active');
    }

    const stream = await prisma.stream.findUnique({ where: { id: streamId } });
    if (!stream) throw new Error('Stream not found');

    // Load server-side encrypted destinations for this user
    const dbDestinations = await prisma.streamDestination.findMany({
      where: { userId: stream.userId, isActive: true },
    });

    // Fallback: use legacy destinations field if no DB destinations configured
    const legacyUrls = (stream.destinations as string[]) ?? [];
    const destUrls: string[] = [];

    for (const dest of dbDestinations) {
      try {
        const key = decryptKey(dest.streamKeyEnc);
        destUrls.push(`${dest.rtmpBaseUrl}/${key}`);
      } catch {
        logger.warn(`Failed to decrypt key for destination ${dest.id} — skipping`);
      }
    }

    // If no DB destinations, fall through to legacy (raw URLs from stream.destinations)
    if (destUrls.length === 0 && legacyUrls.length > 0) {
      destUrls.push(...legacyUrls);
    }

    if (destUrls.length === 0) {
      throw new Error('No active destinations configured. Add at least one destination in Settings.');
    }

    const inputUrl = `rtmp://localhost:1935/live/${stream.streamKey}`;

    const command = ffmpeg(inputUrl).inputOptions(['-re']);

    // ffmpeg options are per-output: each output needs its own copy flags,
    // otherwise every output after the first gets re-encoded.
    const addOutput = (url: string) => command.output(url).format('flv').videoCodec('copy').audioCodec('copy');

    // Output to each decrypted destination URL
    destUrls.forEach((dest) => addOutput(dest));

    // Public HLS copy, keyed by the public viewKey (never the secret publish key).
    // Opt-in: the nginx 'hls' app must exist first, or ffmpeg fails every output.
    if (stream.isPublic && process.env.HLS_RELAY === 'true') addOutput(`rtmp://localhost:1935/hls/${stream.viewKey}`);

    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'STARTING', isLive: false },
    });

    broadcastStreamStatus(streamId, 'STARTING');

    command.on('start', async () => {
      logger.info(`Stream ${streamId} started`);
      const updated = await prisma.stream.update({
        where: { id: streamId },
        data: { status: 'LIVE', isLive: true, startedAt: new Date() },
      });
      broadcastStreamStatus(streamId, 'LIVE');

      // Notify followers asynchronously
      notificationsQueue
        .add('stream_live', { type: 'stream_live', userId: updated.userId, payload: { streamId } })
        .catch(() => { /* ignore queue errors */ });
    });

    command.on('progress', async (progress) => {
      const metrics = {
        bitrate: progress.currentKbps || 0,
        fps: progress.currentFps || 0,
        duration: progress.timemark || '00:00:00',
        frames: progress.frames || 0,
      };

      broadcastMetrics(streamId, metrics);

      try {
        await prisma.streamStats.create({
          data: {
            streamId,
            viewers: 0,
            bitrate: metrics.bitrate,
            fps: metrics.fps,
            resolution: '1920x1080',
            duration: 0,
          },
        });
      } catch (err) {
        logger.warn('Failed to save stream stats:', err);
      }
    });

    command.on('error', async (err) => {
      logger.error(`Stream ${streamId} error:`, err);
      this.activeStreams.delete(streamId);
      await prisma.stream.update({
        where: { id: streamId },
        data: { status: 'ERROR', isLive: false, endedAt: new Date() },
      });
      broadcastStreamStatus(streamId, 'ERROR');
    });

    command.on('end', async () => {
      logger.info(`Stream ${streamId} ended`);
      this.activeStreams.delete(streamId);
      await prisma.stream.update({
        where: { id: streamId },
        data: { status: 'STOPPED', isLive: false, endedAt: new Date() },
      });
      broadcastStreamStatus(streamId, 'STOPPED');
    });

    command.run();
    this.activeStreams.set(streamId, { command, startedAt: new Date() });
  }

  async stopStream(streamId: string): Promise<void> {
    const active = this.activeStreams.get(streamId);
    if (!active) {
      // Still update DB even if not actively tracked
      await prisma.stream.update({
        where: { id: streamId },
        data: { status: 'STOPPED', isLive: false, endedAt: new Date() },
      });
      broadcastStreamStatus(streamId, 'STOPPED');
      return;
    }

    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'STOPPING' },
    });
    broadcastStreamStatus(streamId, 'STOPPING');

    active.command.kill('SIGTERM');
    this.activeStreams.delete(streamId);

    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'STOPPED', isLive: false, endedAt: new Date() },
    });
    broadcastStreamStatus(streamId, 'STOPPED');
  }

  async getStreamStatus(streamId: string): Promise<string> {
    const stream = await prisma.stream.findUnique({
      where: { id: streamId },
      select: { status: true },
    });
    return stream?.status || 'IDLE';
  }

  getAllActiveStreamIds(): string[] {
    return Array.from(this.activeStreams.keys());
  }

  getActiveStreamsCount(): number {
    return this.activeStreams.size;
  }
}

export const streamManager = new StreamManager();
