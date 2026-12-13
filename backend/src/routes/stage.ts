import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { broadcastAlert } from '../websocket';
import { logger } from '../config/logger';

const router = Router();

// POST /api/stage/request  — guest requests to join stage
router.post('/request', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { streamId, guestName } = z.object({
      streamId:  z.string(),
      guestName: z.string().min(1).max(50),
    }).parse(req.body);

    const stream = await prisma.stream.findUnique({ where: { id: streamId } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    // Reject duplicate pending request
    const existing = await prisma.stageRequest.findFirst({
      where: { streamId, userId: req.user!.id, status: 'pending' },
    });
    if (existing) { res.json({ request: existing }); return; }

    const request = await prisma.stageRequest.create({
      data: { streamId, userId: req.user!.id, guestName },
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
    }

    res.json({ request: updated });
  } catch (err) {
    logger.error('Stage approve/reject error:', err);
    res.status(400).json({ error: 'Invalid request' });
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
      data: { status: 'left', resolvedAt: new Date() },
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error('Stage leave/kick error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
