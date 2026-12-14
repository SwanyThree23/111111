import { Router, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, optionalAuth, AuthRequest } from '../middleware/auth';
import { getOrCreateUserKeys, rotateStreamKey } from '../utils/userKeys';
import { streamManager } from '../services/stream-manager';
import { syncGuestRelays, guestChannelCounts } from '../services/guest-relay';
import { broadcastStageOrder } from '../websocket';
import { startYouTubeChat, stopYouTubeChat } from '../services/chat-poller';
import { startTwitchChat, stopTwitchChat } from '../services/twitch-chat';
import { logger } from '../config/logger';

const router = Router();

// ── Public discovery — no auth required ───────────────────────────────────────

router.get('/public', async (req, res): Promise<void> => {
  try {
    const { category, q, live } = req.query as Record<string, string>;

    const where: any = { isPublic: true };
    if (live === 'true') where.isLive = true;
    if (category) where.category = category;
    if (q) where.title = { contains: q, mode: 'insensitive' };

    const streams = await prisma.stream.findMany({
      where,
      orderBy: [{ isLive: 'desc' }, { currentViewers: 'desc' }, { createdAt: 'desc' }],
      take: 50,
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        thumbnailUrl: true,
        status: true,
        isLive: true,
        currentViewers: true,
        startedAt: true,
        createdAt: true,
        user: { select: { id: true, username: true, avatar: true } },
        stats: { orderBy: { timestamp: 'desc' }, take: 1, select: { viewers: true, bitrate: true } },
      },
    });

    const counts = await guestChannelCounts(streams.map((s) => s.id));
    res.json({ streams: streams.map((s) => ({ ...s, guestChannels: counts[s.id] ?? 0 })) });
  } catch (err) {
    logger.error('List public streams error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Authenticated owner routes ────────────────────────────────────────────────

// GET /api/streams  (owner's own streams)
router.get('/', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const streams = await prisma.stream.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      include: { stats: { orderBy: { timestamp: 'desc' }, take: 1 } },
    });
    res.json({ streams });
  } catch (err) {
    logger.error('List streams error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/streams/api-keys/list
router.get('/api-keys/list', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const keys = await prisma.apiKey.findMany({
      where: { userId: req.user!.id },
      select: { id: true, name: true, platform: true, createdAt: true, lastUsed: true },
    });
    res.json({ keys });
  } catch (err) {
    logger.error('List API keys error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/streams/api-keys/:keyId
router.delete('/api-keys/:keyId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const key = await prisma.apiKey.findFirst({
      where: { id: req.params.keyId, userId: req.user!.id },
    });
    if (!key) { res.status(404).json({ error: 'API key not found' }); return; }
    await prisma.apiKey.delete({ where: { id: key.id } });
    res.json({ message: 'API key deleted' });
  } catch (err) {
    logger.error('Delete API key error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Schedule ───────────────────────────────────────────────────────────────
// GET /api/streams/schedule — the host's scheduled rooms with expected guests (pending/approved stage requests)
router.get('/schedule', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rooms = await prisma.stream.findMany({
      where: { userId: req.user!.id, scheduledAt: { not: null }, status: { in: ['IDLE', 'STARTING', 'LIVE'] } },
      orderBy: { scheduledAt: 'asc' },
      take: 500,
      select: {
        id: true, title: true, scheduledAt: true, status: true,
        stageRequests: {
          where: { status: { in: ['pending', 'approved'] } }, orderBy: { requestedAt: 'asc' }, take: 8,
          select: { id: true, status: true, guestName: true, user: { select: { avatar: true } } },
        },
      },
    });
    res.json({ rooms });
  } catch (err) {
    logger.error('Schedule error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const icsEscape = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// GET /api/streams/schedule.ics — upcoming rooms as an iCalendar file
router.get('/schedule.ics', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rooms = await prisma.stream.findMany({
      where: { userId: req.user!.id, scheduledAt: { gte: new Date(Date.now() - 3600_000) }, status: 'IDLE' },
      orderBy: { scheduledAt: 'asc' }, take: 200, select: { id: true, title: true, description: true, scheduledAt: true },
    });
    const base = process.env.FRONTEND_URL || 'http://localhost:5173';
    const now = icsDate(new Date());
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SeeWhy LIVE//Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (const r of rooms) {
      const start = r.scheduledAt!;
      lines.push('BEGIN:VEVENT', `UID:${r.id}@seewhy.live`, `DTSTAMP:${now}`, `DTSTART:${icsDate(start)}`,
        `DTEND:${icsDate(new Date(start.getTime() + 3600_000))}`, `SUMMARY:${icsEscape(r.title)}`,
        ...(r.description ? [`DESCRIPTION:${icsEscape(r.description.slice(0, 500))}`] : []),
        `URL:${base}/streams/${r.id}`, 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="seewhy-schedule.ics"');
    res.send(lines.join('\r\n') + '\r\n');
  } catch (err) {
    logger.error('ICS error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/streams/:id/host-first — keep the host's own tile first in the stage order
router.put('/:id/host-first', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (typeof req.body?.enabled !== 'boolean') { res.status(400).json({ error: 'enabled must be boolean' }); return; }
    const r = await prisma.stream.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { hostFirst: req.body.enabled } });
    if (!r.count) { res.status(404).json({ error: 'Stream not found' }); return; }
    broadcastStageOrder(req.params.id, []);
    res.json({ hostFirst: req.body.enabled });
  } catch (err) {
    logger.error('Host first error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/streams/my-key — the user's stable publish key + public view key
router.get('/my-key', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { streamKey, viewKey } = await getOrCreateUserKeys(req.user!.id);
    const u = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { streamKeyIssuedAt: true } });
    // Advisory only: the key does not expire. This is how old it is vs. the recommended rotation interval.
    const rotateAfterDays = Number(process.env.STREAM_KEY_ROTATE_DAYS) || 90;
    res.json({ streamKey, viewKey, whepUrl: `https://live.seewhy.live/whep/${viewKey}`, issuedAt: u?.streamKeyIssuedAt, rotateAfterDays });
  } catch (err) {
    logger.error('Get stream key error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/streams/rotate-key — new publish key (the view key stays so shared links keep working)
router.post('/rotate-key', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const live = await prisma.stream.findFirst({ where: { userId: req.user!.id, isLive: true }, select: { id: true } });
    if (live) { res.status(409).json({ error: 'End your live stream before rotating the key' }); return; }
    await getOrCreateUserKeys(req.user!.id);
    res.json({ streamKey: await rotateStreamKey(req.user!.id) });
  } catch (err) {
    logger.error('Rotate stream key error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/streams/:id  — owners always see it; non-owners see public streams only
router.get('/:id', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;

    const stream = await prisma.stream.findFirst({
      where: {
        id: req.params.id,
        OR: [
          { userId },        // owner always has access
          { isPublic: true }, // anyone can view public streams
        ],
      },
      include: {
        stats: { orderBy: { timestamp: 'desc' }, take: 10 },
        user:  { select: { id: true, username: true, avatar: true, bio: true } },
        vdoRoom: userId ? true : false,
      },
    });

    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    // Hide stream key from non-owners
    const isOwner = stream.userId === userId;
    const payload: any = { ...stream };
    if (!isOwner) {
      delete payload.streamKey;
      delete payload.destinations;
    }

    res.json({ stream: payload });
  } catch (err) {
    logger.error('Get stream error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/streams
router.post('/', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const schema = z.object({
      title:                z.string().min(1),
      description:          z.string().optional(),
      destinations:         z.array(z.string()).optional(),
      scheduledAt:          z.string().optional(),
      isPublic:             z.boolean().optional(),
      category:             z.string().optional(),
      paywallEnabled:       z.boolean().optional(),
      paywallPreviewSeconds: z.number().int().min(0).optional(),
      workspaceSlug:        z.string().optional(),
    });
    const body = schema.parse(req.body);

    // Resolve workspaceId from slug (verify membership)
    let workspaceId: string | undefined;
    if (body.workspaceSlug) {
      const ws = await prisma.workspace.findUnique({ where: { slug: body.workspaceSlug } });
      if (ws) {
        const member = await prisma.workspaceMember.findFirst({
          where: { workspaceId: ws.id, userId: req.user!.id },
        });
        if (member) workspaceId = ws.id;
      }
    }

    const { streamKey, viewKey } = await getOrCreateUserKeys(req.user!.id);
    const stream = await prisma.stream.create({
      data: {
        userId:                req.user!.id,
        title:                 body.title,
        description:           body.description,
        streamKey,
        viewKey,
        destinations:          body.destinations || [],
        scheduledAt:           body.scheduledAt ? new Date(body.scheduledAt) : undefined,
        isPublic:              body.isPublic ?? false,
        category:              body.category,
        paywallEnabled:        body.paywallEnabled ?? false,
        paywallPreviewSeconds: body.paywallPreviewSeconds ?? 300,
        ...(workspaceId && { workspaceId }),
      },
    });
    res.status(201).json({ stream });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors }); return; }
    logger.error('Create stream error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/streams/:id
router.patch('/:id', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const existing = await prisma.stream.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) { res.status(404).json({ error: 'Stream not found' }); return; }

    const schema = z.object({
      title:                 z.string().min(1).optional(),
      description:           z.string().optional(),
      destinations:          z.array(z.string()).optional(),
      scheduledAt:           z.string().nullable().optional(),
      isPublic:              z.boolean().optional(),
      category:              z.string().optional(),
      thumbnailUrl:          z.string().url().optional(),
      paywallEnabled:        z.boolean().optional(),
      paywallPreviewSeconds: z.number().int().min(0).optional(),
    });
    const body = schema.parse(req.body);
    if (body.scheduledAt !== undefined && existing.status !== 'IDLE') {
      res.status(409).json({ error: 'Only rooms that have not started can be rescheduled' });
      return;
    }

    const stream = await prisma.stream.update({
      where: { id: req.params.id },
      data: {
        ...(body.title                 !== undefined && { title: body.title }),
        ...(body.description           !== undefined && { description: body.description }),
        ...(body.destinations          !== undefined && { destinations: body.destinations }),
        ...(body.scheduledAt           !== undefined && { scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null }),
        ...(body.isPublic              !== undefined && { isPublic: body.isPublic }),
        ...(body.category              !== undefined && { category: body.category }),
        ...(body.thumbnailUrl          !== undefined && { thumbnailUrl: body.thumbnailUrl }),
        ...(body.paywallEnabled        !== undefined && { paywallEnabled: body.paywallEnabled }),
        ...(body.paywallPreviewSeconds !== undefined && { paywallPreviewSeconds: body.paywallPreviewSeconds }),
      },
    });
    res.json({ stream });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors }); return; }
    logger.error('Update stream error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/streams/:id
router.delete('/:id', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const existing = await prisma.stream.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) { res.status(404).json({ error: 'Stream not found' }); return; }

    if (existing.isLive) await streamManager.stopStream(req.params.id);
    await prisma.stream.delete({ where: { id: req.params.id } });
    res.json({ message: 'Stream deleted' });
  } catch (err) {
    logger.error('Delete stream error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/streams/:id/guest-destinations — host opt-in for guests broadcasting to their own channels
router.put('/:id/guest-destinations', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') { res.status(400).json({ error: 'enabled must be boolean' }); return; }
    const stream = await prisma.stream.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    await prisma.stream.update({ where: { id: stream.id }, data: { allowGuestDestinations: enabled } });
    await syncGuestRelays(stream.id);
    res.json({ allowGuestDestinations: enabled });
  } catch (err) {
    logger.error('Guest destinations toggle error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/streams/:id/start
router.post('/:id/start', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    await streamManager.startStream(req.params.id);
    // Start YouTube Live Chat polling if the host has configured a channel
    if (stream.youtubeHandle) {
      startYouTubeChat(req.params.id, stream.youtubeHandle).catch(() => {});
    }
    if (stream.twitchChannel) startTwitchChat(req.params.id, stream.twitchChannel);
    res.json({ message: 'Stream started' });
  } catch (err: any) {
    logger.error('Start stream error:', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

// POST /api/streams/:id/stop
router.post('/:id/stop', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    await streamManager.stopStream(req.params.id);
    stopYouTubeChat(req.params.id);
    stopTwitchChat(req.params.id);
    res.json({ message: 'Stream stopped' });
  } catch (err: any) {
    logger.error('Stop stream error:', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

// GET /api/streams/:id/status
router.get('/:id/status', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    const stream = await prisma.stream.findFirst({
      where: {
        id: req.params.id,
        OR: [{ userId }, { isPublic: true }],
      },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    const status = await streamManager.getStreamStatus(req.params.id);
    const latestStats = await prisma.streamStats.findFirst({
      where: { streamId: req.params.id },
      orderBy: { timestamp: 'desc' },
    });

    res.json({ status, stats: latestStats, currentViewers: stream.currentViewers });
  } catch (err) {
    logger.error('Get stream status error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/streams/:id/api-keys
router.post('/:id/api-keys', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    const { name, platform } = req.body;
    if (!name || !platform) { res.status(400).json({ error: 'Name and platform are required' }); return; }

    const key = crypto.randomBytes(32).toString('hex');
    const apiKey = await prisma.apiKey.create({
      data: { userId: req.user!.id, name, key, platform },
    });
    res.status(201).json({ apiKey });
  } catch (err) {
    logger.error('Create API key error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
