import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { broadcastStageRequestUpdate } from '../websocket';
import { logger } from '../config/logger';

const router = Router();

// POST /api/backstage/join — guest joins backstage waiting room
router.post('/join', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { streamId, guestName } = z.object({
      streamId:  z.string(),
      guestName: z.string().min(1).max(50),
    }).parse(req.body);

    const stream = await prisma.stream.findUnique({ where: { id: streamId } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }

    // Idempotent — if already waiting, return existing session
    const existing = await prisma.backstageSession.findFirst({
      where: { streamId, userId: req.user!.id, status: 'waiting' },
    });
    if (existing) { res.json({ session: existing }); return; }

    const session = await prisma.backstageSession.create({
      data: { streamId, userId: req.user!.id, guestName },
    });

    // Notify host via WS
    broadcastStageRequestUpdate(streamId, {
      type: 'backstage_guest_joined',
      sessionId: session.id,
      name: guestName,
      userId: req.user!.id,
    });

    res.status(201).json({ session });
  } catch (err) {
    logger.error('Backstage join error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// GET /api/backstage/:streamId — host fetches waiting backstage guests
router.get('/:streamId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId } });
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (stream.userId !== req.user!.id) { res.status(403).json({ error: 'Forbidden' }); return; }

    const sessions = await prisma.backstageSession.findMany({
      where: { streamId: req.params.streamId, status: 'waiting' },
      orderBy: { joinedAt: 'asc' },
      include: { user: { select: { id: true, username: true, avatar: true } } },
    });

    res.json({ sessions });
  } catch (err) {
    logger.error('Backstage fetch error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/backstage/:sessionId — host moves guest to stage or removes them
router.patch('/:sessionId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { action } = z.object({
      action: z.enum(['move_to_stage', 'remove']),
    }).parse(req.body);

    const session = await prisma.backstageSession.findUnique({
      where: { id: req.params.sessionId },
      include: { stream: { select: { userId: true } } },
    });
    if (!session) { res.status(404).json({ error: 'Session not found' }); return; }
    if (session.stream.userId !== req.user!.id) { res.status(403).json({ error: 'Forbidden' }); return; }

    const status = action === 'move_to_stage' ? 'moved' : 'left';
    const updated = await prisma.backstageSession.update({
      where: { id: req.params.sessionId },
      data: { status, leftAt: new Date() },
    });

    res.json({ session: updated });
  } catch (err) {
    logger.error('Backstage action error:', err);
    res.status(400).json({ error: 'Invalid request' });
  }
});

// DELETE /api/backstage/:sessionId — guest leaves backstage
router.delete('/:sessionId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const session = await prisma.backstageSession.findUnique({
      where: { id: req.params.sessionId },
      include: { stream: { select: { userId: true } } },
    });
    if (!session) { res.status(404).json({ error: 'Session not found' }); return; }

    const isHost  = session.stream.userId === req.user!.id;
    const isGuest = session.userId === req.user!.id;
    if (!isHost && !isGuest) { res.status(403).json({ error: 'Forbidden' }); return; }

    await prisma.backstageSession.update({
      where: { id: req.params.sessionId },
      data: { status: 'left', leftAt: new Date() },
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error('Backstage leave error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
