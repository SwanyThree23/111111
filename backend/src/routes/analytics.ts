import { Router, Response } from 'express';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { streamManager } from '../services/stream-manager';
import { logger } from '../config/logger';

const router = Router();

router.use(authenticateToken);

// GET /api/analytics/streams/:streamId
router.get('/streams/:streamId', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: req.params.streamId, userId: req.user!.id },
    });
    if (!stream) {
      res.status(404).json({ error: 'Stream not found' });
      return;
    }

    const stats = await prisma.streamStats.findMany({
      where: { streamId: req.params.streamId },
      orderBy: { timestamp: 'asc' },
      take: 100,
    });

    const chatCount = await prisma.chatMessage.count({ where: { streamId: req.params.streamId } });

    const timeSeries = stats.map((s) => ({
      timestamp: s.timestamp,
      viewers: s.viewers,
      bitrate: s.bitrate,
      fps: s.fps,
    }));

    const avgViewers = stats.length > 0
      ? stats.reduce((sum, s) => sum + s.viewers, 0) / stats.length
      : 0;

    res.json({
      stream: { id: stream.id, title: stream.title, status: stream.status, startedAt: stream.startedAt, endedAt: stream.endedAt },
      timeSeries,
      summary: {
        avgViewers: Math.round(avgViewers),
        peakViewers: stats.reduce((max, s) => Math.max(max, s.viewers), 0),
        totalChatMessages: chatCount,
        duration: stats.length,
      },
    });
  } catch (err) {
    logger.error('Stream analytics error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/analytics/dashboard
router.get('/dashboard', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;

    const totalStreams = await prisma.stream.count({ where: { userId } });
    const liveStreams = await prisma.stream.count({ where: { userId, isLive: true } });

    const streams = await prisma.stream.findMany({
      where: { userId },
      select: { id: true },
    });
    const streamIds = streams.map((s) => s.id);

    const totalChatMessages = streamIds.length > 0
      ? await prisma.chatMessage.count({ where: { streamId: { in: streamIds } } })
      : 0;

    const recentStats = streamIds.length > 0
      ? await prisma.streamStats.findMany({
          where: { streamId: { in: streamIds } },
          orderBy: { timestamp: 'desc' },
          take: 50,
        })
      : [];

    const avgViewers = recentStats.length > 0
      ? Math.round(recentStats.reduce((sum, s) => sum + s.viewers, 0) / recentStats.length)
      : 0;

    res.json({ totalStreams, liveStreams, avgViewers, totalChatMessages });
  } catch (err) {
    logger.error('Dashboard analytics error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/analytics/platforms
router.get('/platforms', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const keys = await prisma.apiKey.findMany({
      where: { userId },
      select: { platform: true, name: true, lastUsed: true },
    });

    const platforms = keys.reduce((acc: Record<string, number>, k) => {
      acc[k.platform] = (acc[k.platform] || 0) + 1;
      return acc;
    }, {});

    res.json({ platforms, keys });
  } catch (err) {
    logger.error('Platform analytics error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/analytics/trends/viewers
router.get('/trends/viewers', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const streams = await prisma.stream.findMany({ where: { userId }, select: { id: true } });
    const streamIds = streams.map((s) => s.id);

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const stats = streamIds.length > 0
      ? await prisma.streamStats.findMany({
          where: { streamId: { in: streamIds }, timestamp: { gte: since } },
          orderBy: { timestamp: 'asc' },
        })
      : [];

    res.json({ trends: stats.map((s) => ({ timestamp: s.timestamp, viewers: s.viewers })) });
  } catch (err) {
    logger.error('Viewer trends error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/analytics/workspace/:slug — workspace-scoped aggregate analytics
router.get('/workspace/:slug', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;

    // Verify membership
    const membership = await prisma.workspaceMember.findFirst({
      where: { workspace: { slug: req.params.slug }, userId },
      include: { workspace: { select: { id: true, name: true, slug: true } } },
    });
    if (!membership) {
      res.status(403).json({ error: 'Not a member of this workspace' });
      return;
    }

    const workspaceId = membership.workspace.id;

    // All stream IDs in this workspace
    const wsStreams = await prisma.stream.findMany({
      where: { workspaceId },
      select: {
        id: true, title: true, userId: true, isLive: true,
        startedAt: true, endedAt: true, currentViewers: true, category: true,
        user: { select: { username: true, avatar: true } },
      },
      orderBy: { startedAt: 'desc' },
      take: 200,
    });
    const streamIds = wsStreams.map((s) => s.id);

    // Basic counts
    const totalStreams = wsStreams.length;
    const liveStreams = wsStreams.filter((s) => s.isLive).length;

    // Chat messages
    const totalChatMessages = streamIds.length > 0
      ? await prisma.chatMessage.count({ where: { streamId: { in: streamIds } } })
      : 0;

    // Tips / revenue
    const tipsAgg = streamIds.length > 0
      ? await prisma.tip.aggregate({
          where: { streamId: { in: streamIds } },
          _sum: { amount: true },
          _count: { id: true },
        })
      : { _sum: { amount: null }, _count: { id: 0 } };

    // Peak & avg viewers from StreamStats
    const allStats = streamIds.length > 0
      ? await prisma.streamStats.findMany({
          where: { streamId: { in: streamIds } },
          select: { streamId: true, viewers: true, timestamp: true },
          orderBy: { timestamp: 'asc' },
        })
      : [];

    const peakViewers = allStats.reduce((m, s) => Math.max(m, s.viewers), 0);
    const avgViewers = allStats.length > 0
      ? Math.round(allStats.reduce((s, r) => s + r.viewers, 0) / allStats.length)
      : 0;

    // 30-day daily viewer trend (bucket by UTC day)
    const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recent30Stats = allStats.filter((s) => s.timestamp >= since30);
    const dailyMap = new Map<string, { sum: number; count: number }>();
    for (const s of recent30Stats) {
      const day = s.timestamp.toISOString().slice(0, 10);
      const existing = dailyMap.get(day) ?? { sum: 0, count: 0 };
      dailyMap.set(day, { sum: existing.sum + s.viewers, count: existing.count + 1 });
    }
    // Fill all 30 days (zero if no data)
    const viewerTrend = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(since30.getTime() + i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const bucket = dailyMap.get(key);
      return {
        date: key,
        avgViewers: bucket ? Math.round(bucket.sum / bucket.count) : 0,
      };
    });

    // Per-stream stats for top streams table
    const statsPerStream = new Map<string, { peak: number; avg: number; count: number }>();
    for (const s of allStats) {
      const cur = statsPerStream.get(s.streamId) ?? { peak: 0, avg: 0, count: 0 };
      statsPerStream.set(s.streamId, {
        peak: Math.max(cur.peak, s.viewers),
        avg: cur.avg + s.viewers,
        count: cur.count + 1,
      });
    }

    const chatPerStream = streamIds.length > 0
      ? await prisma.chatMessage.groupBy({
          by: ['streamId'],
          where: { streamId: { in: streamIds } },
          _count: { id: true },
        })
      : [];
    const chatMap = new Map(chatPerStream.map((r) => [r.streamId, r._count.id]));

    const tipsPerStream = streamIds.length > 0
      ? await prisma.tip.groupBy({
          by: ['streamId'],
          where: { streamId: { in: streamIds } },
          _sum: { amount: true },
        })
      : [];
    const tipsMap = new Map(tipsPerStream.map((r) => [r.streamId as string, r._sum.amount ?? 0]));

    const topStreams = wsStreams
      .map((s) => {
        const stat = statsPerStream.get(s.id);
        return {
          id: s.id,
          title: s.title,
          username: s.user?.username ?? '',
          isLive: s.isLive,
          startedAt: s.startedAt,
          endedAt: s.endedAt,
          peakViewers: stat?.peak ?? 0,
          avgViewers: stat ? Math.round(stat.avg / stat.count) : 0,
          chatMessages: chatMap.get(s.id) ?? 0,
          revenue: tipsMap.get(s.id) ?? 0,
          category: s.category,
        };
      })
      .sort((a, b) => b.peakViewers - a.peakViewers)
      .slice(0, 20);

    // Members + their stream counts
    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId, acceptedAt: { not: null } },
      include: { user: { select: { id: true, username: true, avatar: true } } },
    });
    const streamsByUser = new Map<string, number>();
    for (const s of wsStreams) streamsByUser.set(s.userId, (streamsByUser.get(s.userId) ?? 0) + 1);
    const memberActivity = members
      .filter((m) => m.user)
      .map((m) => ({
        userId: m.userId,
        username: m.user!.username,
        avatar: m.user!.avatar,
        role: m.role,
        streamCount: streamsByUser.get(m.userId!) ?? 0,
      }))
      .sort((a, b) => b.streamCount - a.streamCount);

    res.json({
      workspace: { id: workspaceId, name: membership.workspace.name, slug: membership.workspace.slug },
      summary: { totalStreams, liveStreams, peakViewers, avgViewers, totalChatMessages,
                 totalRevenue: tipsAgg._sum.amount ?? 0, totalTips: tipsAgg._count.id },
      viewerTrend,
      topStreams,
      memberActivity,
    });
  } catch (err) {
    logger.error('Workspace analytics error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/analytics/system
router.get('/system', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const metrics = await prisma.systemMetrics.findMany({
      orderBy: { timestamp: 'desc' },
      take: 20,
    });

    const activeStreams = streamManager.getActiveStreamsCount();

    res.json({ metrics, activeStreams });
  } catch (err) {
    logger.error('System analytics error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
