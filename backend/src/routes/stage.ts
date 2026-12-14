import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { broadcastAlert, notifyHost, notifyUser } from '../websocket';
import { vdoNinjaService } from '../services/vdo-ninja';
import { syncGuestRelays, activeGuestRelayCount, MAX_GUEST_RELAYS_PER_STREAM } from '../services/guest-relay';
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
    if (stream.userId !== req.user!.id) { res.status(403).json({ error: 'Forbidden' }); return; }

    const queue = await prisma.stageRequest.findMany({
      where: { streamId: req.params.streamId, status: { in: ['pending', 'approved'] } },
      orderBy: { requestedAt: 'asc' },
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
      include: { stream: { select: { userId: true } } },
    });
    if (!request) { res.status(404).json({ error: 'Request not found' }); return; }
    if (request.stream.userId !== req.user!.id) { res.status(403).json({ error: 'Forbidden' }); return; }

    const updated = await prisma.stageRequest.update({
      where: { id: req.params.requestId },
      data: { status, slotId: slotId ?? null, resolvedAt: new Date() },
    });

    if (status === 'approved') {
      broadcastAlert(request.streamId, 'guest_join', { guestName: request.guestName });
      if (request.userId) {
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
    res.json({ relayEnabled: enabled, active: activeGuestRelayCount(req.params.streamId) > 0 });
  } catch (err) {
    logger.error('Stage relay toggle error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// GET /api/stage/:streamId/relays — host-only: who is broadcasting to their own channels (labels only, never URLs/keys)
router.get('/:streamId/relays', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId }, select: { userId: true } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (stream.userId !== req.user!.id) { res.status(403).json({ error: 'Forbidden' }); return; }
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
      include: { stream: { select: { userId: true } } },
    });
    if (!request) { res.status(404).json({ error: 'Request not found' }); return; }

    const isHost  = request.stream.userId === req.user!.id;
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
