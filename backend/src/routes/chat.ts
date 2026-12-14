import { Router, Response, NextFunction } from 'express';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { broadcastChatMessage, broadcastAlert } from '../websocket';
import { logger } from '../config/logger';

const router = Router();

// ── GET /api/chat/:streamId ───────────────────────────────────────────────
// Last 100 messages for the stream (public if stream is public)
router.get('/:streamId', async (req, res: Response, next: NextFunction) => {
  try {
    const messages = await prisma.chatMessage.findMany({
      where:   { streamId: req.params.streamId },
      orderBy: { timestamp: 'asc' },
      take:    100,
      select:  { id: true, username: true, message: true, platform: true,
                 avatarUrl: true, isPinned: true, timestamp: true },
    });
    res.json({ messages });
  } catch (err) { next(err); }
});

// ── POST /api/chat/:streamId/send ────────────────────────────────────────
// Authenticated user sends a message
router.post('/:streamId/send', authenticateToken, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const caller = req.user!;
    const { message } = req.body as { message: string };
    if (!message?.trim()) return res.status(400).json({ error: 'message required' });

    const stream = await prisma.stream.findUnique({ where: { id: req.params.streamId } });
    if (!stream) return res.status(404).json({ error: 'Stream not found' });

    const row = await prisma.chatMessage.create({
      data: {
        streamId: req.params.streamId,
        userId:   caller.id,
        username: caller.username || caller.email,
        message:  message.trim().slice(0, 500),
        platform: 'internal',
      },
    });

    broadcastChatMessage(req.params.streamId, {
      id: row.id, username: row.username, message: row.message,
      platform: row.platform, isPinned: false, timestamp: row.timestamp,
    });
    res.json({ ok: true, id: row.id });
  } catch (err) { next(err); }
});

// ── POST /api/chat/:streamId/pin ─────────────────────────────────────────
// Host pins a message; unpins all others first
router.post('/:streamId/pin', authenticateToken, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const caller = req.user!;
    const stream = await prisma.stream.findFirst({ where: { id: req.params.streamId, userId: caller.id } });
    if (!stream) return res.status(403).json({ error: 'Forbidden' });

    const { messageId } = req.body as { messageId: string };
    // Unpin all, then pin the target
    await prisma.chatMessage.updateMany({ where: { streamId: req.params.streamId, isPinned: true }, data: { isPinned: false } });
    const pinned = await prisma.chatMessage.update({ where: { id: messageId }, data: { isPinned: true } });
    await prisma.stream.update({ where: { id: req.params.streamId }, data: { pinnedChatText: pinned.message } });

    broadcastChatMessage(req.params.streamId, { type: 'pin_update', pinnedId: messageId, pinnedText: pinned.message });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── DELETE /api/chat/:streamId/pin ───────────────────────────────────────
router.delete('/:streamId/pin', authenticateToken, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const caller = req.user!;
    const stream = await prisma.stream.findFirst({ where: { id: req.params.streamId, userId: caller.id } });
    if (!stream) return res.status(403).json({ error: 'Forbidden' });

    await prisma.chatMessage.updateMany({ where: { streamId: req.params.streamId, isPinned: true }, data: { isPinned: false } });
    await prisma.stream.update({ where: { id: req.params.streamId }, data: { pinnedChatText: null } });

    broadcastChatMessage(req.params.streamId, { type: 'pin_update', pinnedId: null, pinnedText: null });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── POST /api/chat/:streamId/sources ─────────────────────────────────────
// Host sets external chat source channels (YouTube handle / Twitch channel)
router.post('/:streamId/sources', authenticateToken, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const caller = req.user!;
    const stream = await prisma.stream.findFirst({ where: { id: req.params.streamId, userId: caller.id } });
    if (!stream) return res.status(403).json({ error: 'Forbidden' });

    const { youtubeHandle, twitchChannel, kickChannel } = req.body as {
      youtubeHandle?: string; twitchChannel?: string; kickChannel?: string;
    };
    await prisma.stream.update({
      where: { id: req.params.streamId },
      data: {
        youtubeHandle: youtubeHandle ?? stream.youtubeHandle,
        twitchChannel: twitchChannel ?? stream.twitchChannel,
        kickChannel:   kickChannel   ?? stream.kickChannel,
      },
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

export default router;
