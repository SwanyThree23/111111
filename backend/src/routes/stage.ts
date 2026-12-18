import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { canProduceStream } from '../middleware/workspace';
import { authenticateToken, optionalAuth, AuthRequest } from '../middleware/auth';
import { broadcastAlert, notifyHost, notifyUser, broadcastGuestSpotlight, broadcastStageOrder, getLatencyHistory } from '../websocket';
import { vdoNinjaService } from '../services/vdo-ninja';
import { syncGuestRelays, activeGuestRelayCount, getCostreams, MAX_GUEST_RELAYS_PER_STREAM } from '../services/guest-relay';
import { logger } from '../config/logger';

const router = Router();

// POST /api/stage/request  — guest requests to join stage
router.post('/request', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // guestName from the client is ignored: identity is the authenticated username
    const { streamId } = z.object({
      streamId:  z.string(),
      guestName: z.string().max(50).optional(),
    }).parse(req.body);
    const guestName = req.user!.username;

    const stream = await prisma.stream.findUnique({ where: { id: streamId } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    if (stream.userId === req.user!.id) { res.status(400).json({ error: 'You are the host' }); return; }

    // Reject duplicate pending/approved request
    const existing = await prisma.stageRequest.findFirst({
      where: { streamId, userId: req.user!.id, status: { in: ['pending', 'approved'] } },
    });
    if (existing) { res.json({ request: existing }); return; }

    const request = await prisma.stageRequest.create({
      data: { streamId, userId: req.user!.id, guestName },
    });

    notifyHost(streamId, {
      type: 'stage_request_new',
      requestId: request.id,
      name: guestName,
      userId: req.user!.id,
    });

    res.status(201).json({ request });
  } catch (err) {
    logger.error('Stage request error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// GET /api/stage/:streamId/queue  — host fetches pending queue
router.get('/:streamId/queue', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }

    const queue = await prisma.stageRequest.findMany({
      where: { streamId: req.params.streamId, status: { in: ['pending', 'approved'] } },
      orderBy: [{ pinned: 'desc' }, { position: 'asc' }, { requestedAt: 'asc' }],
      include: { user: { select: { id: true, username: true, avatar: true } } },
    });

    res.json({ queue });
  } catch (err) {
    logger.error('Stage queue fetch error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/stage/:requestId  — host approves/rejects
router.patch('/:requestId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { status, slotId } = z.object({
      status: z.enum(['approved', 'rejected']),
      slotId: z.string().optional(),
    }).parse(req.body);

    const request = await prisma.stageRequest.findUnique({
      where: { id: req.params.requestId },
      include: { stream: { select: { userId: true, workspaceId: true } } },
    });
    if (!request) { res.status(404).json({ error: 'Request not found' }); return; }
    if (!(await canProduceStream(req.user!.id, request.stream))) { res.status(403).json({ error: 'Forbidden' }); return; }

    const updated = await prisma.stageRequest.update({
      where: { id: req.params.requestId },
      data: { status, slotId: slotId ?? null, resolvedAt: new Date() },
    });

    if (status === 'approved') {
      broadcastAlert(request.streamId, 'guest_join', { guestName: request.guestName });
      if (request.userId) {
        const u = await prisma.user.findUnique({ where: { id: request.userId }, select: { username: true, avatar: true } });
        // On approval only the guest's identity is announced; channels appear after they opt in to relay
        broadcastGuestSpotlight(request.streamId, { userId: request.userId, name: u?.username ?? request.guestName, avatar: u?.avatar ?? null, channels: [], followers: 0 });
        // Push the join link to the verified guest so they go on stage in one tap
        let guestUrl: string | null = null;
        try { guestUrl = (await vdoNinjaService.createRoom(request.streamId)).guestUrl; } catch { /* no VDO room */ }
        notifyUser(request.streamId, request.userId, {
          type: 'stage_approved', requestId: request.id, slotId: updated.slotId, guestUrl,
        });
      }
    } else if (request.userId) {
      notifyUser(request.streamId, request.userId, { type: 'stage_rejected', requestId: request.id });
    }

    res.json({ request: updated });
  } catch (err) {
    logger.error('Stage approve/reject error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// GET /api/stage/:streamId/me — guest's own stage state (never exposes other guests' data)
router.get('/:streamId/me', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({
      where: { id: req.params.streamId },
      select: { allowGuestDestinations: true },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    const request = await prisma.stageRequest.findFirst({
      where: { streamId: req.params.streamId, userId: req.user!.id, status: { in: ['pending', 'approved'] } },
      orderBy: { requestedAt: 'desc' },
    });
    let guestUrl: string | null = null;
    if (request?.status === 'approved') {
      try { guestUrl = (await vdoNinjaService.createRoom(req.params.streamId)).guestUrl; } catch { /* none */ }
    }
    const destinationCount = await prisma.streamDestination.count({ where: { userId: req.user!.id, isActive: true } });
    res.json({
      request: request ? { id: request.id, status: request.status, slotId: request.slotId, relayEnabled: request.relayEnabled } : null,
      guestUrl,
      allowGuestDestinations: stream.allowGuestDestinations,
      destinationCount,
    });
  } catch (err) {
    logger.error('Stage me error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/stage/:streamId/relay — approved guest opts in/out of broadcasting the show to their own destinations
router.put('/:streamId/relay', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    const stream = await prisma.stream.findUnique({
      where: { id: req.params.streamId },
      select: { allowGuestDestinations: true },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    const request = await prisma.stageRequest.findFirst({
      where: { streamId: req.params.streamId, userId: req.user!.id, status: 'approved' },
    });
    if (!request) { res.status(403).json({ error: 'You must be on stage to do this' }); return; }
    if (enabled) {
      if (!stream.allowGuestDestinations) { res.status(403).json({ error: 'The host has not enabled guest destinations' }); return; }
      const count = await prisma.streamDestination.count({ where: { userId: req.user!.id, isActive: true } });
      if (count === 0) { res.status(400).json({ error: 'Add at least one destination first' }); return; }
      const others = await prisma.stageRequest.count({
        where: { streamId: req.params.streamId, status: 'approved', relayEnabled: true, NOT: { id: request.id } },
      });
      if (others >= MAX_GUEST_RELAYS_PER_STREAM) { res.status(409).json({ error: 'Guest broadcast limit reached for this show' }); return; }
    }
    await prisma.stageRequest.update({ where: { id: request.id }, data: { relayEnabled: enabled } });
    await syncGuestRelays(req.params.streamId);
    if (enabled) {
      const card = (await getCostreams(req.params.streamId, false)).find((c) => c.userId === req.user!.id);
      if (card) broadcastGuestSpotlight(req.params.streamId, { userId: card.userId, name: card.username, avatar: card.avatar, channels: card.channels, followers: card.followers });
    }
    broadcastStageOrder(req.params.streamId, []); // nudge viewers to refetch co-stream cards
    res.json({ relayEnabled: enabled, active: activeGuestRelayCount(req.params.streamId) > 0 });
  } catch (err) {
    logger.error('Stage relay toggle error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// PUT /api/stage/:streamId/order — host sets who appears first on stage
router.put('/:streamId/order', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { ids } = z.object({ ids: z.array(z.string()).max(50) }).parse(req.body);
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId }, select: { userId: true, workspaceId: true } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }
    const owned = await prisma.stageRequest.findMany({ where: { streamId: req.params.streamId, id: { in: ids } }, select: { id: true } });
    const ok = new Set(owned.map((o) => o.id));
    await prisma.$transaction(ids.filter((id) => ok.has(id)).map((id, i) => prisma.stageRequest.update({ where: { id }, data: { position: i + 1 } })));
    broadcastStageOrder(req.params.streamId, ids.filter((id) => ok.has(id)));
    res.json({ ok: true });
  } catch (err) {
    logger.error('Stage order error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// GET /api/stage/:streamId/costreams — viewers: guests currently broadcasting, with public channel links
router.get('/:streamId/costreams', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId }, select: { id: true } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    const costreams = await getCostreams(req.params.streamId);
    res.json({ costreams, totalFollowers: costreams.reduce((n, c) => n + c.followers, 0) });
  } catch (err) {
    logger.error('Costreams error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/stage/:streamId/pin — host pins a guest to the top of the stage order (or unpins)
router.put('/:streamId/pin', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { requestId, pinned } = z.object({ requestId: z.string(), pinned: z.boolean() }).parse(req.body);
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId }, select: { userId: true, workspaceId: true } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }
    const r = await prisma.stageRequest.updateMany({ where: { id: requestId, streamId: req.params.streamId }, data: { pinned } });
    if (!r.count) { res.status(404).json({ error: 'Request not found' }); return; }
    broadcastStageOrder(req.params.streamId, []);
    res.json({ ok: true });
  } catch (err) {
    logger.error('Stage pin error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// GET /api/stage/:streamId/lineup — viewers: the on-stage order (host tile first if pinned), names and avatars only
router.get('/:streamId/lineup', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({
      where: { id: req.params.streamId },
      select: { hostFirst: true, user: { select: { id: true, username: true, avatar: true } } },
    });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    const rows = await prisma.stageRequest.findMany({
      where: { streamId: req.params.streamId, status: 'approved', userId: { not: null } },
      orderBy: [{ pinned: 'desc' }, { position: 'asc' }, { requestedAt: 'asc' }],
      include: { user: { select: { id: true, username: true, avatar: true } } },
    });
    const guests = rows.filter((r) => r.user).map((r) => ({ userId: r.user!.id, username: r.user!.username, avatar: r.user!.avatar, pinned: r.pinned, isHost: false }));
    const host = { userId: stream.user.id, username: stream.user.username, avatar: stream.user.avatar, pinned: stream.hostFirst, isHost: true };
    res.json({ lineup: stream.hostFirst ? [host, ...guests] : [...guests, host] });
  } catch (err) {
    logger.error('Lineup error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/stage/:streamId/crew — host: on-stage guests in stage order with relay state, reach and connection latency
router.get('/:streamId/crew', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId }, select: { userId: true, workspaceId: true, hostFirst: true } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }
    const rows = await prisma.stageRequest.findMany({
      where: { streamId: req.params.streamId, status: 'approved' },
      orderBy: [{ pinned: 'desc' }, { position: 'asc' }, { requestedAt: 'asc' }],
      include: { user: { select: { id: true, username: true, avatar: true,
        streamDestinations: { where: { isActive: true }, select: { platform: true, followers: true } } } } },
    });
    const guests = rows.filter((r) => r.user);
    const latency = getLatencyHistory(req.params.streamId, guests.map((g) => g.user!.id));
    const crew = guests.map((r) => ({
      requestId: r.id,
      userId: r.user!.id,
      username: r.user!.username,
      avatar: r.user!.avatar,
      slotId: r.slotId,
      pinned: r.pinned,
      relayEnabled: r.relayEnabled,
      platforms: r.relayEnabled ? r.user!.streamDestinations.map((d) => d.platform) : [],
      followers: r.relayEnabled ? r.user!.streamDestinations.reduce((n, d) => n + (d.followers ?? 0), 0) : 0,
      latency: latency[r.user!.id] ?? [],
    }));
    res.json({ hostFirst: stream.hostFirst, crew, totalReach: crew.reduce((n, c) => n + c.followers, 0), guestChannels: crew.reduce((n, c) => n + c.platforms.length, 0) });
  } catch (err) {
    logger.error('Crew error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/stage/:streamId/relays — host-only: who is broadcasting to their own channels (labels only, never URLs/keys)
router.get('/:streamId/relays', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId }, select: { userId: true, workspaceId: true } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }
    const rows = await prisma.stageRequest.findMany({
      where: { streamId: req.params.streamId, status: 'approved', relayEnabled: true },
      include: { user: { select: { id: true, username: true, streamDestinations: { where: { isActive: true }, select: { platform: true } } } } },
    });
    res.json({
      relays: rows.filter((r) => r.user).map((r) => ({
        userId: r.user!.id,
        username: r.user!.username,
        platforms: r.user!.streamDestinations.map((d) => d.platform),
      })),
    });
  } catch (err) {
    logger.error('Stage relays error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/stage/:requestId  — guest leaves or host kicks
router.delete('/:requestId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const request = await prisma.stageRequest.findUnique({
      where: { id: req.params.requestId },
      include: { stream: { select: { userId: true, workspaceId: true } } },
    });
    if (!request) { res.status(404).json({ error: 'Request not found' }); return; }

    const isHost  = await canProduceStream(req.user!.id, request.stream);
    const isGuest = request.userId === req.user!.id;
    if (!isHost && !isGuest) { res.status(403).json({ error: 'Forbidden' }); return; }

    await prisma.stageRequest.update({
      where: { id: req.params.requestId },
      data: { status: 'left', resolvedAt: new Date(), relayEnabled: false },
    });
    // A guest who leaves or is kicked stops broadcasting to their channels immediately
    syncGuestRelays(request.streamId).catch(() => { /* ignore */ });
    if (isHost && request.userId) notifyUser(request.streamId, request.userId, { type: 'stage_removed', requestId: request.id });

    res.json({ ok: true });
  } catch (err) {
    logger.error('Stage leave/kick error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
