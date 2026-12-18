import { xpFor, currentStreak, longestStreak, badgesFor } from '../utils/loyalty';
import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, optionalAuth, AuthRequest } from '../middleware/auth';
import { logger } from '../config/logger';

const router = Router();

// ── Public profile ─────────────────────────────────────────────────────────────

router.get('/:username', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({
      where: { username: req.params.username },
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        avatar: true,
        bio: true,
        isPublic: true,
        createdAt: true,
        _count: { select: { followers: true, following: true, streams: true } },
        streams: {
          where: { isPublic: true },
          orderBy: [{ isLive: 'desc' }, { createdAt: 'desc' }],
          take: 12,
          select: {
            id: true, title: true, description: true, category: true,
            thumbnailUrl: true, isLive: true, currentViewers: true,
            status: true, startedAt: true, createdAt: true,
            stats: { orderBy: { timestamp: 'desc' }, take: 1, select: { viewers: true } },
          },
        },
      },
    });

    if (!user || !user.isPublic) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    // Is the requesting user following this creator?
    let isFollowing = false;
    if (req.user) {
      const follow = await prisma.follow.findUnique({
        where: { followerId_followingId: { followerId: req.user.id, followingId: user.id } },
      });
      isFollowing = !!follow;
    }

    // Top tips received (last 30 days)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const tipLeaderboard = await prisma.tip.groupBy({
      by: ['username'],
      where: { toUserId: user.id, createdAt: { gte: thirtyDaysAgo } },
      _sum: { amount: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: 10,
    });

    res.json({ user, isFollowing, tipLeaderboard });
  } catch (err) {
    logger.error('Get user profile error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Follow / Unfollow ─────────────────────────────────────────────────────────

router.post('/:username/follow', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const target = await prisma.user.findUnique({ where: { username: req.params.username } });
    if (!target || !target.isPublic) { res.status(404).json({ error: 'User not found' }); return; }
    if (target.id === req.user!.id) { res.status(400).json({ error: 'Cannot follow yourself' }); return; }

    const existing = await prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: req.user!.id, followingId: target.id } },
    });

    if (existing) {
      // Unfollow
      await prisma.follow.delete({ where: { id: existing.id } });
      res.json({ following: false });
    } else {
      // Follow + notify
      await prisma.follow.create({ data: { followerId: req.user!.id, followingId: target.id } });
      await prisma.notification.create({
        data: {
          userId:  target.id,
          type:    'new_follower',
          title:   'New follower',
          body:    `${req.user!.username} started following you`,
          data:    { followerId: req.user!.id, followerUsername: req.user!.username },
        },
      });
      res.json({ following: true });
    }
  } catch (err) {
    logger.error('Follow error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Followers / Following lists ───────────────────────────────────────────────

// GET /api/users/:username/loyalty — public community leaderboard for a creator.
// Only the creator's followers appear (an existing public relationship); points never reveal tip amounts.
router.get('/:username/loyalty', async (req, res: Response): Promise<void> => {
  try {
    const creator = await prisma.user.findUnique({ where: { username: req.params.username }, select: { id: true } });
    if (!creator) { res.status(404).json({ error: 'User not found' }); return; }
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const streams = await prisma.stream.findMany({
      where: { userId: creator.id, isPublic: true, startedAt: { gte: since, not: null }, endedAt: { not: null } },
      orderBy: { startedAt: 'asc' }, take: 50, select: { id: true },
    });
    const ids = streams.map((s) => s.id);
    const followers = await prisma.follow.findMany({ where: { followingId: creator.id }, select: { followerId: true }, take: 5000 });
    const fanIds = followers.map((f) => f.followerId);
    if (ids.length === 0 || fanIds.length === 0) { res.json({ streams: ids.length, leaders: [] }); return; }

    const [sessions, chats, tips, users] = await Promise.all([
      prisma.viewerSession.findMany({ where: { streamId: { in: ids }, userId: { in: fanIds }, leftAt: { not: null } }, select: { streamId: true, userId: true, joinedAt: true, leftAt: true } }),
      prisma.chatMessage.groupBy({ by: ['userId'], where: { streamId: { in: ids }, userId: { in: fanIds } }, _count: { _all: true } }),
      prisma.tip.groupBy({ by: ['fromUserId'], where: { toUserId: creator.id, fromUserId: { in: fanIds } }, _sum: { amount: true } }),
      prisma.user.findMany({ where: { id: { in: fanIds } }, select: { id: true, username: true, avatar: true } }),
    ]);
    const secs = new Map<string, number>();
    for (const x of sessions) {
      const k = `${x.userId}|${x.streamId}`;
      secs.set(k, (secs.get(k) ?? 0) + Math.max(0, (x.leftAt!.getTime() - x.joinedAt.getTime()) / 1000));
    }
    const msgBy = new Map(chats.map((c) => [c.userId as string, c._count._all]));
    const tipBy = new Map(tips.map((t) => [t.fromUserId as string, t._sum.amount ?? 0]));

    const leaders = users.map((u) => {
      const flags = ids.map((sid) => (secs.get(`${u.id}|${sid}`) ?? 0) >= 30);
      const attended = flags.filter(Boolean).length;
      const tip = tipBy.get(u.id) ?? 0;
      const streak = currentStreak(flags);
      return {
        username: u.username, avatar: u.avatar, attended, streak, bestStreak: longestStreak(flags),
        xp: xpFor(attended, msgBy.get(u.id) ?? 0, tip), badges: badgesFor(attended, streak, tip > 0),
      };
    }).filter((l) => l.xp > 0).sort((a, b) => b.xp - a.xp || b.streak - a.streak).slice(0, 10);

    res.json({ streams: ids.length, leaders });
    return;
  } catch { res.status(500).json({ error: 'Failed to load leaderboard' }); return; }
});

router.get('/:username/followers', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { username: req.params.username } });
    if (!user || !user.isPublic) { res.status(404).json({ error: 'User not found' }); return; }

    const followers = await prisma.follow.findMany({
      where: { followingId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        createdAt: true,
        follower: { select: { id: true, username: true, avatar: true, bio: true } },
      },
    });

    res.json({ followers: followers.map((f) => ({ ...f.follower, followedAt: f.createdAt })) });
  } catch (err) {
    logger.error('Get followers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/:username/following', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { username: req.params.username } });
    if (!user || !user.isPublic) { res.status(404).json({ error: 'User not found' }); return; }

    const following = await prisma.follow.findMany({
      where: { followerId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        createdAt: true,
        following: { select: { id: true, username: true, avatar: true, bio: true } },
      },
    });

    res.json({ following: following.map((f) => ({ ...f.following, followedAt: f.createdAt })) });
  } catch (err) {
    logger.error('Get following error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Notifications (auth required) ────────────────────────────────────────────

router.get('/me/notifications', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const unreadCount = await prisma.notification.count({
      where: { userId: req.user!.id, isRead: false },
    });
    res.json({ notifications, unreadCount });
  } catch (err) {
    logger.error('Get notifications error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.patch('/me/notifications/read-all', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data:  { isRead: true },
    });
    res.json({ updated: true });
  } catch (err) {
    logger.error('Mark notifications read error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.patch('/me/notifications/:id/read', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id },
      data:  { isRead: true },
    });
    res.json({ updated: true });
  } catch (err) {
    logger.error('Mark notification read error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Tip history (own) ─────────────────────────────────────────────────────────

router.get('/me/tips', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [received, sent] = await Promise.all([
      prisma.tip.findMany({
        where: { toUserId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { stream: { select: { id: true, title: true } } },
      }),
      prisma.tip.findMany({
        where: { fromUserId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { stream: { select: { id: true, title: true } } },
      }),
    ]);
    res.json({ received, sent });
  } catch (err) {
    logger.error('Get tips error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Update own profile ────────────────────────────────────────────────────────

router.patch('/me/profile', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const schema = z.object({
      firstName: z.string().optional(),
      lastName:  z.string().optional(),
      bio:       z.string().max(500).optional(),
      avatar:    z.string().url().optional(),
      isPublic:  z.boolean().optional(),
    });
    const body = schema.parse(req.body);

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: body,
      select: { id: true, username: true, email: true, firstName: true, lastName: true, avatar: true, bio: true, isPublic: true },
    });
    res.json({ user });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors }); return; }
    logger.error('Update profile error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Direct payment handles (no platform fee) ─────────────────────────────────

const handle = z.string().trim().transform((v) => v.replace(/^[@$]/, '')).pipe(z.string().regex(/^[A-Za-z0-9._-]{1,40}$/)).nullable().optional();
const handlesSchema = z.object({
  paypalHandle:  handle,
  cashappHandle: handle,
  venmoHandle:   handle,
  chimeHandle:   handle,
  zelleContact:  z.string().trim().regex(/^[A-Za-z0-9._%+@-]{3,80}$/).nullable().optional(),
});
const HANDLE_SELECT = { paypalHandle: true, cashappHandle: true, venmoHandle: true, zelleContact: true, chimeHandle: true } as const;

router.put('/me/payment-handles', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const body = handlesSchema.parse(req.body);
    const data = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    const user = await prisma.user.update({ where: { id: req.user!.id }, data, select: HANDLE_SELECT });
    res.json({ handles: user });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Invalid handle format' }); return; }
    logger.error('Update payment handles error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/me/payment-handles', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: HANDLE_SELECT });
    res.json({ handles: user });
  } catch (err) {
    logger.error('Get payment handles error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/:username/payment-handles', async (req, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { username: req.params.username }, select: HANDLE_SELECT });
    if (!user) { res.status(404).json({ error: 'User not found' }); return; }
    res.json({ handles: user });
  } catch (err) {
    logger.error('Public payment handles error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
