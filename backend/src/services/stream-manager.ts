import ffmpeg from 'fluent-ffmpeg';
import { prisma } from '../server';
import { broadcastMetrics, broadcastStreamStatus } from '../websocket';
import { notificationsQueue } from '../workers';
import { decryptKey } from '../utils/encrypt';
import { logger } from '../config/logger';
import { syncGuestRelays, stopAllGuestRelays, rtmpInputUrl } from './guest-relay';

interface ActiveStream {
  command?: ffmpeg.FfmpegCommand;   // undefined while armed and waiting for ingest
  streamKey: string;
  startedAt: Date;
  stopRequested: boolean;
  retries: number;
  statsAt: number;
}

const STATS_INTERVAL_MS = 15_000;
const MAX_RELAY_RETRIES = 3;

// Strip anything that looks like an RTMP URL (destination keys) from ffmpeg errors.
function redact(msg: string): string {
  return msg.replace(/rtmps?:\/\/\S+/gi, 'rtmp://[redacted]');
}

class StreamManager {
  private activeStreams = new Map<string, ActiveStream>();
  private destUrls = new Map<string, { urls: string[]; hls?: string }>();
  private ingestActive = new Set<string>();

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

    const active: ActiveStream = {
      streamKey: stream.streamKey,
      startedAt: new Date(),
      stopRequested: false,
      retries: 0,
      statsAt: 0,
    };
    this.activeStreams.set(streamId, active);
    this.destUrls.set(streamId, { urls: destUrls, hls: stream.isPublic && process.env.HLS_RELAY === 'true' ? stream.viewKey : undefined });

    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'STARTING', isLive: false },
    });
    broadcastStreamStatus(streamId, 'STARTING');

    // Armed. The relay launches when the encoder (OBS etc.) actually publishes.
    if (this.ingestActive.has(stream.streamKey) || (await this.probeIngest(stream.streamKey))) {
      this.ingestActive.add(stream.streamKey);
      this.launchRelay(streamId);
    }
  }

  /** Called by the nginx on_publish hook once the key was validated. */
  onIngestStart(streamKey: string): void {
    this.ingestActive.add(streamKey);
    for (const [streamId, a] of this.activeStreams) {
      if (a.streamKey === streamKey && !a.command && !a.stopRequested) this.launchRelay(streamId);
    }
  }

  /** Called by the nginx on_publish_done hook. Relay goes back to waiting; OBS may reconnect. */
  onIngestEnd(streamKey: string): void {
    this.ingestActive.delete(streamKey);
    for (const [streamId, a] of this.activeStreams) {
      if (a.streamKey !== streamKey || a.stopRequested) continue;
      if (a.command) {
        const cmd = a.command;
        a.command = undefined;
        try { cmd.kill('SIGTERM'); } catch { /* gone */ }
      }
      stopAllGuestRelays(streamId);
      prisma.stream.update({ where: { id: streamId }, data: { status: 'STARTING', isLive: false } })
        .then(() => broadcastStreamStatus(streamId, 'STARTING'))
        .catch(() => { /* ignore */ });
    }
  }

  private async probeIngest(streamKey: string): Promise<boolean> {
    const url = process.env.RTMP_STAT_URL;
    if (!url) return false;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
      return r.ok && (await r.text()).includes(`<name>${streamKey}</name>`);
    } catch {
      return false;
    }
  }

  private launchRelay(streamId: string): void {
    const active = this.activeStreams.get(streamId);
    const cfg = this.destUrls.get(streamId);
    if (!active || !cfg || active.command || active.stopRequested) return;

    const command = ffmpeg(rtmpInputUrl(active.streamKey)).inputOptions(['-re']);
    // ffmpeg options are per-output: each output needs its own copy flags,
    // otherwise every output after the first gets re-encoded.
    const addOutput = (url: string) => command.output(url).format('flv').videoCodec('copy').audioCodec('copy');
    cfg.urls.forEach((u) => addOutput(u));
    // Public HLS copy, keyed by the public viewKey (never the secret publish key).
    if (cfg.hls) addOutput(`${process.env.RTMP_HLS_URL || 'rtmp://localhost:1935/hls'}/${cfg.hls}`);

    active.command = command;
    let wentLive = false;

    command.on('progress', async (progress) => {
      if (active.command !== command) return;
      if (!wentLive) {
        wentLive = true;
        active.retries = 0;
        try {
          const updated = await prisma.stream.update({
            where: { id: streamId },
            data: { status: 'LIVE', isLive: true, startedAt: new Date() },
          });
          broadcastStreamStatus(streamId, 'LIVE');
          notificationsQueue
            .add('stream_live', { type: 'stream_live', userId: updated.userId, payload: { streamId } })
            .catch(() => { /* ignore queue errors */ });
          syncGuestRelays(streamId).catch(() => { /* ignore */ });
        } catch (err) {
          logger.warn('Failed to mark stream live');
        }
      }
      const metrics = {
        bitrate: progress.currentKbps || 0,
        fps: progress.currentFps || 0,
        duration: progress.timemark || '00:00:00',
        frames: progress.frames || 0,
      };
      broadcastMetrics(streamId, metrics);

      const now = Date.now();
      if (now - active.statsAt >= STATS_INTERVAL_MS) {
        active.statsAt = now;
        prisma.streamStats.create({
          data: { streamId, viewers: 0, bitrate: metrics.bitrate, fps: metrics.fps, resolution: '', duration: 0 },
        }).catch(() => logger.warn('Failed to save stream stats'));
      }
    });

    command.on('error', async (err) => {
      if (active.stopRequested || active.command !== command) return; // intentional kill / ingest ended
      active.command = undefined;
      logger.error(`Stream ${streamId} relay error: ${redact(String(err?.message ?? err))}`);
      stopAllGuestRelays(streamId);
      if (active.retries < MAX_RELAY_RETRIES && this.ingestActive.has(active.streamKey)) {
        active.retries++;
        await prisma.stream.update({ where: { id: streamId }, data: { status: 'STARTING', isLive: false } }).catch(() => {});
        broadcastStreamStatus(streamId, 'STARTING');
        setTimeout(() => this.launchRelay(streamId), 2000 * active.retries);
        return;
      }
      this.activeStreams.delete(streamId);
      this.destUrls.delete(streamId);
      await prisma.stream.update({
        where: { id: streamId },
        data: { status: 'ERROR', isLive: false, endedAt: new Date() },
      }).catch(() => {});
      broadcastStreamStatus(streamId, 'ERROR');
    });

    command.on('end', async () => {
      if (active.stopRequested || active.command !== command) return;
      // ffmpeg ended on its own (encoder disconnected without a hook): wait for re-publish
      active.command = undefined;
      stopAllGuestRelays(streamId);
      await prisma.stream.update({ where: { id: streamId }, data: { status: 'STARTING', isLive: false } }).catch(() => {});
      broadcastStreamStatus(streamId, 'STARTING');
    });

    command.run();
  }

  async stopStream(streamId: string): Promise<void> {
    const active = this.activeStreams.get(streamId);
    stopAllGuestRelays(streamId);
    if (active) {
      active.stopRequested = true;
      this.activeStreams.delete(streamId);
      this.destUrls.delete(streamId);
      await prisma.stream.update({ where: { id: streamId }, data: { status: 'STOPPING' } }).catch(() => {});
      broadcastStreamStatus(streamId, 'STOPPING');
      try { active.command?.kill('SIGTERM'); } catch { /* gone */ }
    }
    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'STOPPED', isLive: false, endedAt: new Date() },
    });
    broadcastStreamStatus(streamId, 'STOPPED');
  }

  /** On boot, nothing is running: clear rows left LIVE/STARTING by a previous process. */
  async reconcile(): Promise<void> {
    const r = await prisma.stream.updateMany({
      where: { status: { in: ['STARTING', 'LIVE', 'STOPPING'] } },
      data: { status: 'STOPPED', isLive: false, endedAt: new Date() },
    });
    if (r.count) logger.info(`Reconciled ${r.count} stale stream(s)`);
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
