import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { encryptKey } from '../utils/encrypt';
import { logger } from '../config/logger';

import { refreshUserRelays } from '../services/guest-relay';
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
        channelUrl: true,
        followers: true,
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

// Custom destinations are written to by the server's ffmpeg, so they must be public rtmp(s) hosts:
// no file:/http: schemes, no loopback/private/link-local/internal targets (SSRF), no URL credentials.
export function isSafeRtmpUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'rtmp:' && u.protocol !== 'rtmps:') return false;
  if (u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') && !h.includes(':')) return false;            // bare names like localhost, nginx-rtmp
  if (/\.(local|internal|localdomain|lan|home|corp)$/.test(h)) return false;
  if (h.includes(':')) return false;                                   // IPv6 literals: not allowed
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false;
  } else if (/^[\d.]+$/.test(h) || /^0x/i.test(h)) {
    return false;                                                      // odd numeric forms (decimal/hex IPs)
  }
  return true;
}

// Public channel page shown on the viewer co-stream card. https only, no credentials, host must fit the platform.
const CHANNEL_HOSTS: Record<string, RegExp> = {
  youtube:  /(^|\.)(youtube\.com|youtu\.be)$/,
  twitch:   /(^|\.)twitch\.tv$/,
  kick:     /(^|\.)kick\.com$/,
  facebook: /(^|\.)(facebook\.com|fb\.watch)$/,
  twitter:  /(^|\.)(x\.com|twitter\.com)$/,
};
export function isSafeChannelUrl(raw: string, platform: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || raw.length > 300) return false;
  const h = u.hostname.toLowerCase();
  const rule = CHANNEL_HOSTS[platform];
  if (rule) return rule.test(h);
  return h.includes('.') && !/^[\d.]+$/.test(h) && !/\.(local|internal|lan)$/.test(h);
}

// POST /api/destinations — add a destination with server-side key storage
router.post('/', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const body = z.object({
      label:       z.string().min(1).max(60),
      platform:    z.enum(['youtube', 'twitch', 'kick', 'facebook', 'twitter', 'custom']),
      rtmpBaseUrl: z.string().url().optional(),
      streamKey:   z.string().min(1).max(500),
      channelUrl:  z.string().max(300).optional(),
      followers:   z.number().int().min(0).max(2_000_000_000).optional(),
    }).parse(req.body);
    if (body.channelUrl && !isSafeChannelUrl(body.channelUrl, body.platform)) {
      res.status(400).json({ error: 'Channel link must be an https URL on the platform' });
      return;
    }

    // For known platforms use the preset RTMP base URL; custom requires rtmpBaseUrl
    const rtmpBaseUrl = body.platform === 'custom'
      ? body.rtmpBaseUrl!
      : PLATFORM_RTMP[body.platform];

    if (!rtmpBaseUrl) { res.status(400).json({ error: 'rtmpBaseUrl required for custom platform' }); return; }
    if (body.platform === 'custom' && !isSafeRtmpUrl(rtmpBaseUrl)) {
      res.status(400).json({ error: 'Custom destinations must be a public rtmp:// or rtmps:// URL' });
      return;
    }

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
        channelUrl:   body.channelUrl || null,
        followers:    body.followers ?? null,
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
      channelUrl: z.string().max(300).nullable().optional(),
      followers:  z.number().int().min(0).max(2_000_000_000).nullable().optional(),
    }).parse(req.body);

    const existing = await prisma.streamDestination.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) { res.status(404).json({ error: 'Destination not found' }); return; }
    if (body.channelUrl && !isSafeChannelUrl(body.channelUrl, existing.platform)) {
      res.status(400).json({ error: 'Channel link must be an https URL on the platform' });
      return;
    }

    const dest = await prisma.streamDestination.update({
      where: { id: req.params.id },
      data: {
        ...(body.label    !== undefined && { label:        body.label }),
        ...(body.isActive !== undefined && { isActive:     body.isActive }),
        ...(body.streamKey               && { streamKeyEnc: encryptKey(body.streamKey) }),
        ...(body.channelUrl !== undefined && { channelUrl: body.channelUrl || null }),
        ...(body.followers  !== undefined && { followers:  body.followers }),
      },
      select: { id: true, label: true, platform: true, rtmpBaseUrl: true, isActive: true, channelUrl: true, followers: true, updatedAt: true },
    });

    refreshUserRelays(req.user!.id).catch(() => { /* ignore */ });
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
    refreshUserRelays(req.user!.id).catch(() => { /* ignore */ });
    res.json({ ok: true });
  } catch (err) {
    logger.error('Delete destination error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { PLATFORM_RTMP };
export default router;
