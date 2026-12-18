import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, optionalAuth, AuthRequest } from '../middleware/auth';
import { canProduceStream } from '../middleware/workspace';

const router = Router();

// Discussion is readable on public rooms (or by the owner/crew) and open for posting once the stream has ended.
async function loadStream(id: string) {
  return prisma.stream.findUnique({
    where: { id },
    select: { id: true, userId: true, workspaceId: true, isPublic: true, status: true, startedAt: true, endedAt: true },
  });
}

router.get('/:streamId', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await loadStream(req.params.streamId);
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    const mine = req.user ? await canProduceStream(req.user.id, stream) : false;
    if (!stream.isPublic && !mine) { res.status(404).json({ error: 'Stream not found' }); return; }
    const rows = await prisma.streamComment.findMany({
      where: { streamId: stream.id },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'asc' }],
      take: 300,
      select: { id: true, userId: true, username: true, body: true, offsetSeconds: true, pinned: true, createdAt: true },
    });
    const durationSeconds = stream.startedAt && stream.endedAt
      ? Math.max(0, Math.round((stream.endedAt.getTime() - stream.startedAt.getTime()) / 1000)) : null;
    res.json({
      open: stream.status === 'STOPPED',
      durationSeconds,
      canModerate: mine,
      comments: rows.map((c) => ({ ...c, mine: c.userId === req.user?.id, userId: undefined })),
    });
    return;
  } catch { res.status(500).json({ error: 'Failed to load discussion' }); return; }
});

const postSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  offsetSeconds: z.number().int().min(0).max(60 * 60 * 24).optional(),
});

router.post('/:streamId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { body, offsetSeconds } = postSchema.parse(req.body);
    const stream = await loadStream(req.params.streamId);
    if (!stream || (!stream.isPublic && !(await canProduceStream(req.user!.id, stream)))) {
      res.status(404).json({ error: 'Stream not found' }); return;
    }
    if (stream.status !== 'STOPPED') { res.status(409).json({ error: 'Discussion opens when the stream ends' }); return; }
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { username: true } });
    if (!user) { res.status(401).json({ error: 'Unauthorized' }); return; }
    // Clamp the anchor to the stream's length so it points at a real moment.
    const max = stream.startedAt && stream.endedAt ? Math.round((stream.endedAt.getTime() - stream.startedAt.getTime()) / 1000) : undefined;
    const anchor = offsetSeconds === undefined ? null : max === undefined ? offsetSeconds : Math.min(offsetSeconds, max);
    const recent = await prisma.streamComment.count({
      where: { streamId: stream.id, userId: req.user!.id, createdAt: { gt: new Date(Date.now() - 60_000) } },
    });
    if (recent >= 5) { res.status(429).json({ error: 'Slow down: 5 comments per minute' }); return; }
    const c = await prisma.streamComment.create({
      data: { streamId: stream.id, userId: req.user!.id, username: user.username, body, offsetSeconds: anchor },
      select: { id: true, username: true, body: true, offsetSeconds: true, pinned: true, createdAt: true },
    });
    res.status(201).json({ ...c, mine: true });
    return;
  } catch (e) {
    if (e instanceof z.ZodError) { res.status(400).json({ error: 'Comment must be 1–1000 characters' }); return; }
    res.status(500).json({ error: 'Failed to post comment' }); return;
  }
});

// Author, or the room's owner/producers, can delete; owner/producers can pin (one pinned comment at a time).
router.delete('/:streamId/:commentId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [stream, c] = await Promise.all([
      loadStream(req.params.streamId),
      prisma.streamComment.findFirst({ where: { id: req.params.commentId, streamId: req.params.streamId }, select: { id: true, userId: true } }),
    ]);
    if (!stream || !c) { res.status(404).json({ error: 'Not found' }); return; }
    if (c.userId !== req.user!.id && !(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }
    await prisma.streamComment.delete({ where: { id: c.id } });
    res.json({ ok: true });
    return;
  } catch { res.status(500).json({ error: 'Failed to delete' }); return; }
});

router.put('/:streamId/:commentId/pin', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { pinned } = z.object({ pinned: z.boolean() }).parse(req.body);
    const stream = await loadStream(req.params.streamId);
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return; }
    const target = await prisma.streamComment.findFirst({ where: { id: req.params.commentId, streamId: stream.id }, select: { id: true } });
    if (!target) { res.status(404).json({ error: 'Not found' }); return; }
    await prisma.$transaction([
      prisma.streamComment.updateMany({ where: { streamId: stream.id, pinned: true }, data: { pinned: false } }),
      ...(pinned ? [prisma.streamComment.update({ where: { id: target.id }, data: { pinned: true } })] : []),
    ]);
    res.json({ ok: true });
    return;
  } catch { res.status(400).json({ error: 'Invalid request' }); return; }
});

export default router;
