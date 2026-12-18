import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { classifyFan, FanFacts, Segment } from '../utils/fans';

const router = Router();
router.use(authenticateToken);

const WINDOW_DAYS = 180;
const MIN_WATCH_SECONDS = 30;

// Builds the creator's signed-in audience from watch sessions, tips, chat and follows. Own streams only.
async function loadFans(creatorId: string) {
  const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const [sessions, tips, chats, follows] = await Promise.all([
    prisma.viewerSession.findMany({
      where: { stream: { userId: creatorId }, userId: { not: creatorId }, leftAt: { not: null }, joinedAt: { gte: since } },
      select: { streamId: true, userId: true, joinedAt: true, leftAt: true },
      take: 50000,
    }),
    prisma.tip.findMany({ where: { toUserId: creatorId, fromUserId: { not: null }, createdAt: { gte: since } }, select: { fromUserId: true, amount: true, createdAt: true } }),
    prisma.chatMessage.groupBy({ by: ['userId'], where: { stream: { userId: creatorId }, userId: { not: null, notIn: [creatorId] }, timestamp: { gte: since } }, _count: { _all: true } }),
    prisma.follow.findMany({ where: { followingId: creatorId }, select: { followerId: true } }),
  ]);

  const watch = new Map<string, number>(); // `${userId}|${streamId}` -> seconds
  const seen = new Map<string, { first: number; last: number }>();
  for (const s of sessions) {
    const k = `${s.userId}|${s.streamId}`;
    watch.set(k, (watch.get(k) ?? 0) + Math.max(0, (s.leftAt!.getTime() - s.joinedAt.getTime()) / 1000));
    const t = seen.get(s.userId) ?? { first: s.joinedAt.getTime(), last: s.leftAt!.getTime() };
    t.first = Math.min(t.first, s.joinedAt.getTime()); t.last = Math.max(t.last, s.leftAt!.getTime());
    seen.set(s.userId, t);
  }
  const attended = new Map<string, number>();
  for (const [k, sec] of watch) if (sec >= MIN_WATCH_SECONDS) { const u = k.slice(0, k.indexOf('|')); attended.set(u, (attended.get(u) ?? 0) + 1); }

  const tipBy = new Map<string, { cents: number; first: number; last: number }>();
  for (const t of tips) {
    const r = tipBy.get(t.fromUserId!) ?? { cents: 0, first: t.createdAt.getTime(), last: t.createdAt.getTime() };
    r.cents += t.amount; r.first = Math.min(r.first, t.createdAt.getTime()); r.last = Math.max(r.last, t.createdAt.getTime());
    tipBy.set(t.fromUserId!, r);
  }
  const chatBy = new Map(chats.map((c) => [c.userId as string, c._count._all]));
  const followers = new Set(follows.map((f) => f.followerId));

  const ids = new Set<string>([...attended.keys(), ...tipBy.keys()]);
  const users = ids.size ? await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, username: true, avatar: true } }) : [];
  const now = Date.now();
  return users.map((u) => {
    const sn = seen.get(u.id); const tp = tipBy.get(u.id);
    const facts: FanFacts = {
      tipCents: tp?.cents ?? 0,
      streamsAttended: attended.get(u.id) ?? 0,
      firstSeen: Math.min(sn?.first ?? Infinity, tp?.first ?? Infinity),
      lastSeen: Math.max(sn?.last ?? 0, tp?.last ?? 0),
    };
    return {
      id: u.id, username: u.username, avatar: u.avatar,
      segment: classifyFan(facts, now), ...facts,
      messages: chatBy.get(u.id) ?? 0, follows: followers.has(u.id),
    };
  }).sort((a, b) => b.tipCents - a.tipCents || b.streamsAttended - a.streamsAttended);
}

// GET /api/fans — segmented list of the creator's signed-in audience (last 180 days)
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const fans = await loadFans(req.user!.id);
    const counts: Record<Segment, number> = { superfan: 0, regular: 0, at_risk: 0, new: 0, casual: 0 };
    for (const f of fans) counts[f.segment]++;
    res.json({ windowDays: WINDOW_DAYS, counts, fans: fans.slice(0, 200).map((f) => ({ ...f, firstSeen: undefined, lastSeen: new Date(f.lastSeen).toISOString() })) });
    return;
  } catch { res.status(500).json({ error: 'Failed to load fans' }); return; }
});

const notifySchema = z.object({
  segment: z.enum(['superfan', 'regular', 'at_risk', 'new']),
  message: z.string().trim().min(1).max(140),
});

// POST /api/fans/notify — one in-app message per 24h, only to FOLLOWERS in the chosen segment.
router.post('/notify', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { segment, message } = notifySchema.parse(req.body);
    const me = req.user!.id;
    const recent = await prisma.notification.findFirst({
      where: { type: 'creator_message', createdAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) }, data: { path: ['creatorId'], equals: me } },
      select: { id: true },
    });
    if (recent) { res.status(429).json({ error: 'You can message fans once every 24 hours' }); return; }
    const creator = await prisma.user.findUnique({ where: { id: me }, select: { username: true } });
    if (!creator) { res.status(401).json({ error: 'Unauthorized' }); return; }
    const audience = (await loadFans(me)).filter((f) => f.segment === segment && f.follows).slice(0, 1000);
    if (audience.length === 0) { res.status(409).json({ error: 'No followers in this segment yet' }); return; }
    await prisma.notification.createMany({
      data: audience.map((f) => ({
        userId: f.id, type: 'creator_message', title: `Message from @${creator.username}`, body: message,
        data: { creatorId: me, segment },
      })),
    });
    res.json({ sent: audience.length });
    return;
  } catch (e) {
    if (e instanceof z.ZodError) { res.status(400).json({ error: 'Message must be 1–140 characters and a valid segment' }); return; }
    res.status(500).json({ error: 'Failed to send' }); return;
  }
});

export default router;
