import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { encryptKey } from '../utils/encrypt';
import { logger } from '../config/logger';

const router = Router();

// Known platform RTMP base URLs (server-defined — users never change these)
const PLATFORM_RTMP: Record<string, string> = {
  youtube:  'rtmp://a.rtmp.youtube.com/live2',
  twitch:   'rtmp://live.twitch.tv/app',
  kick:     'rtmp://fa723fc1b171.global-contribute.live-video.net/app',
  facebook: 'rtmps://live-api-s.facebook.com:443/rtmp',
  twitter:  'rtmps://ingest.pscp.tv:443/x',
};

// GET /api/destinations — list user's destinations (streamKey NEVER returned)
router.get('/', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const destinations = await prisma.streamDestination.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        label: true,
        platform: true,
        rtmpBaseUrl: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        // streamKeyEnc intentionally excluded
      },
    });
    res.json({ destinations, platformDefaults: PLATFORM_RTMP });
  } catch (err) {
    logger.error('List destinations error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/destinations — add a destination with server-side key storage
router.post('/', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const body = z.object({
      label:       z.string().min(1).max(60),
      platform:    z.enum(['youtube', 'twitch', 'kick', 'facebook', 'twitter', 'custom']),
      rtmpBaseUrl: z.string().url().optional(),
      streamKey:   z.string().min(1).max(500),
    }).parse(req.body);

    // For known platforms use the preset RTMP base URL; custom requires rtmpBaseUrl
    const rtmpBaseUrl = body.platform === 'custom'
      ? body.rtmpBaseUrl!
      : PLATFORM_RTMP[body.platform];

    if (!rtmpBaseUrl) { res.status(400).json({ error: 'rtmpBaseUrl required for custom platform' }); return; }

    // Enforce per-user limit
    const count = await prisma.streamDestination.count({ where: { userId: req.user!.id } });
    if (count >= 10) { res.status(400).json({ error: 'Maximum 10 destinations per account' }); return; }

    const dest = await prisma.streamDestination.create({
      data: {
        userId:       req.user!.id,
        label:        body.label,
        platform:     body.platform,
        rtmpBaseUrl,
        streamKeyEnc: encryptKey(body.streamKey),
      },
      select: { id: true, label: true, platform: true, rtmpBaseUrl: true, isActive: true, createdAt: true },
    });

    res.status(201).json({ destination: dest });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors }); return; }
    logger.error('Create destination error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/destinations/:id — update label, toggle active, or rotate key
router.patch('/:id', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const body = z.object({
      label:     z.string().min(1).max(60).optional(),
      isActive:  z.boolean().optional(),
      streamKey: z.string().min(1).max(500).optional(),
    }).parse(req.body);

    const existing = await prisma.streamDestination.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) { res.status(404).json({ error: 'Destination not found' }); return; }

    const dest = await prisma.streamDestination.update({
      where: { id: req.params.id },
      data: {
        ...(body.label    !== undefined && { label:        body.label }),
        ...(body.isActive !== undefined && { isActive:     body.isActive }),
        ...(body.streamKey               && { streamKeyEnc: encryptKey(body.streamKey) }),
      },
      select: { id: true, label: true, platform: true, rtmpBaseUrl: true, isActive: true, updatedAt: true },
    });

    res.json({ destination: dest });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors }); return; }
    logger.error('Update destination error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/destinations/:id
router.delete('/:id', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const existing = await prisma.streamDestination.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) { res.status(404).json({ error: 'Destination not found' }); return; }

    await prisma.streamDestination.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    logger.error('Delete destination error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { PLATFORM_RTMP };
export default router;
