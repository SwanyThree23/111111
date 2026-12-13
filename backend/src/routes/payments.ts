import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken, optionalAuth, AuthRequest } from '../middleware/auth';
import { stripeService } from '../services/stripe-service';
import { prisma } from '../server';
import { logger } from '../config/logger';
import { broadcastAlert } from '../websocket';
import express from 'express';

const router = Router();

// ─── Stripe Connect Onboarding ────────────────────────────────────────────────

router.post('/connect/onboard', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { email: true },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const result = await stripeService.createConnectAccount(req.user!.id, user.email);

    // Persist the Stripe account ID on the user record
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { stripeAccountId: result.accountId },
    });

    res.json({ onboardingUrl: result.onboardingUrl, accountId: result.accountId });
  } catch (error) {
    logger.error('Stripe onboarding error:', error);
    res.status(500).json({ error: 'Failed to start Stripe onboarding' });
  }
});

router.get('/connect/status/:accountId', authenticateToken, async (req, res) => {
  try {
    const status = await stripeService.getConnectAccountStatus(req.params.accountId);
    res.json({ status });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get account status' });
  }
});

// ─── Tip Payment ──────────────────────────────────────────────────────────────

router.post('/tip', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      amount:            z.number().min(100).max(100000),
      currency:          z.string().default('usd'),
      toUserId:          z.string(),
      toUsername:        z.string(),
      toStripeAccountId: z.string(),
      streamId:          z.string().optional(),
      roomId:            z.string().optional(),
      message:           z.string().max(200).optional(),
    });

    const data = schema.parse(req.body);
    const fromUsername = req.user!.username || req.user!.email.split('@')[0];

    const result = await stripeService.createTipPaymentIntent({
      amount:            data.amount,
      currency:          data.currency,
      toUserId:          data.toUserId,
      toUsername:        data.toUsername,
      toStripeAccountId: data.toStripeAccountId,
      roomId:            data.roomId || data.streamId || '',
      message:           data.message,
      fromUserId:        req.user!.id,
      fromUsername,
    });

    // Persist the tip record
    await prisma.tip.create({
      data: {
        streamId:   data.streamId || null,
        fromUserId: req.user!.id,
        toUserId:   data.toUserId,
        username:   fromUsername,
        amount:     data.amount,
        message:    data.message,
        platform:   'stripe',
      },
    });

    // Fire OBS overlay alert
    if (data.streamId) {
      broadcastAlert(data.streamId, 'tip', {
        username: fromUsername,
        amount:   data.amount,
        message:  data.message,
      });
    }

    // Notify the recipient
    await prisma.notification.create({
      data: {
        userId: data.toUserId,
        type:   'tip_received',
        title:  'You received a tip!',
        body:   `${fromUsername} tipped you $${(data.amount / 100).toFixed(2)}${data.message ? ` — "${data.message}"` : ''}`,
        data:   { amount: data.amount, fromUserId: req.user!.id, fromUsername, streamId: data.streamId },
      },
    });

    res.json({
      clientSecret:  result.clientSecret,
      platformFee:   result.platformFee,
      creatorAmount: result.creatorAmount,
      breakdown: {
        total:           data.amount,
        platformPercent: parseInt(process.env.PLATFORM_FEE_PERCENT || '10'),
        platformFee:     result.platformFee,
        creatorReceives: result.creatorAmount,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    logger.error('Tip payment error:', error);
    res.status(500).json({ error: 'Failed to create tip payment' });
  }
});

// ─── DB-backed Leaderboard ────────────────────────────────────────────────────

router.get('/leaderboard/:streamId', optionalAuth, async (req, res) => {
  try {
    const rows = await prisma.tip.groupBy({
      by:      ['username', 'fromUserId'],
      where:   { streamId: req.params.streamId },
      _sum:    { amount: true },
      orderBy: { _sum: { amount: 'desc' } },
      take:    20,
    });

    const leaderboard = rows.map((r, i) => ({
      rank:      i + 1,
      username:  r.username,
      userId:    r.fromUserId,
      totalTips: r._sum.amount ?? 0,
    }));

    // Fallback to Stripe-service leaderboard when no DB entries yet
    if (leaderboard.length === 0) {
      try {
        const stripeLb = await stripeService.getLeaderboard(req.params.streamId);
        return res.json({ leaderboard: stripeLb });
      } catch { /* ignore */ }
    }

    res.json({ leaderboard });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get leaderboard' });
  }
});

// ─── Recent tips for a stream ─────────────────────────────────────────────────

router.get('/tips/:streamId', optionalAuth, async (req, res) => {
  try {
    const tips = await prisma.tip.findMany({
      where:   { streamId: req.params.streamId },
      orderBy: { createdAt: 'desc' },
      take:    100,
      select: {
        id: true, username: true, amount: true, message: true, createdAt: true,
        fromUser: { select: { id: true, username: true, avatar: true } },
      },
    });
    res.json({ tips });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get tips' });
  }
});

// ─── Workspace revenue summary ───────────────────────────────────────────────
// GET /payments/workspace/:slug/revenue
router.get('/workspace/:slug/revenue', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const workspace = await prisma.workspace.findUnique({
      where: { slug: req.params.slug },
      include: { streams: { select: { id: true } } },
    });
    if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

    const streamIds = workspace.streams.map((s) => s.id);

    // All-time totals
    const totals = await prisma.tip.aggregate({
      where: { streamId: { in: streamIds } },
      _sum: { amount: true },
      _count: { id: true },
    });

    // Last 30 days
    const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const last30 = await prisma.tip.aggregate({
      where: { streamId: { in: streamIds }, createdAt: { gte: since30 } },
      _sum: { amount: true },
      _count: { id: true },
    });

    // Top supporters (all-time)
    const topSupporters = await prisma.tip.groupBy({
      by: ['username', 'fromUserId'],
      where: { streamId: { in: streamIds } },
      _sum: { amount: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: 10,
    });

    // Recent 20 tips
    const recentTips = await prisma.tip.findMany({
      where: { streamId: { in: streamIds } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true, username: true, amount: true, message: true, createdAt: true,
        stream: { select: { id: true, title: true } },
        fromUser: { select: { id: true, username: true, avatar: true } },
      },
    });

    // Revenue by stream (top 10)
    const byStream = await prisma.tip.groupBy({
      by: ['streamId'],
      where: { streamId: { in: streamIds } },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: 10,
    });

    // Enrich stream names
    const streamMap = Object.fromEntries(
      (await prisma.stream.findMany({
        where: { id: { in: byStream.map((b) => b.streamId!).filter(Boolean) } },
        select: { id: true, title: true },
      })).map((s) => [s.id, s.title])
    );

    res.json({
      allTime:  { total: totals._sum.amount ?? 0, count: totals._count.id },
      last30d:  { total: last30._sum.amount ?? 0, count: last30._count.id },
      topSupporters: topSupporters.map((r, i) => ({
        rank: i + 1,
        username: r.username,
        userId: r.fromUserId,
        total: r._sum.amount ?? 0,
      })),
      recentTips,
      byStream: byStream.map((b) => ({
        streamId: b.streamId,
        title: b.streamId ? (streamMap[b.streamId] ?? 'Unknown') : '—',
        total: b._sum.amount ?? 0,
        count: b._count.id,
      })),
    });
  } catch (error) {
    logger.error('Workspace revenue error:', error);
    res.status(500).json({ error: 'Failed to get revenue data' });
  }
});

// ─── Stripe Webhook ───────────────────────────────────────────────────────────

router.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const sig = req.headers['stripe-signature'];
    if (!sig) return res.status(400).json({ error: 'Missing stripe signature' });

    try {
      const event = await stripeService.handleWebhook(req.body as Buffer, sig as string);
      res.json({ received: true, type: event.type });
    } catch (error) {
      logger.error('Webhook processing error:', error);
      res.status(400).json({ error: 'Webhook processing failed' });
    }
  }
);

export default router;
