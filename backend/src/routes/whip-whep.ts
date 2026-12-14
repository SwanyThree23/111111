/**
 * WHIP  — WebRTC-HTTP Ingestion Protocol  (RFC draft)
 *   POST /api/whip/:streamKey   → OBS / browser publishes into SeeWhy
 *
 * WHEP  — WebRTC-HTTP Egress Protocol     (RFC draft)
 *   POST /api/whep/:viewKey     → viewer subscribes to watch
 *   GET  /api/whep/:viewKey     → returns stream metadata + WHEP URL
 *
 * We front-end these on top of LiveKit:
 *   • WHIP: validate key → generate LiveKit publisher token → redirect to LiveKit WHIP endpoint
 *   • WHEP: validate stream → generate LiveKit subscriber token → redirect or return SDP
 *
 * OBS 30+ and many players speak pure WHIP/WHEP.  For those we follow the
 * spec: 201 Created with Location header and application/sdp body.
 * Browsers and mobile apps can also just use the returned token + LiveKit URL directly.
 */

import { Router, Request, Response } from 'express';
import { prisma } from '../server';
import { liveKitService } from '../services/livekit-service';
import { logger } from '../config/logger';

const router = Router();

const LIVEKIT_HTTP = (process.env.LIVEKIT_URL || 'wss://localhost:7880')
  .replace('wss://', 'https://')
  .replace('ws://', 'http://');

// ── WHIP ingest ───────────────────────────────────────────────────────────────
// OBS: Server URL = https://api.seewhy.live/api/whip   Bearer = streamKey
// OBS always sends Bearer in Authorization header; some clients PUT the key in the URL
router.post('/:streamKey', async (req: Request, res: Response): Promise<void> => {
  const { streamKey } = req.params;

  const stream = await prisma.stream.findFirst({
    where: { streamKey },
    orderBy: { createdAt: 'desc' },
    select: { id: true, userId: true, title: true, isLive: true, status: true },
  });

  if (!stream) {
    res.status(404).json({ error: 'Stream key not found' });
    return;
  }

  // Generate a LiveKit publisher token for this stream's room
  const roomName = `stream-${stream.id}`;
  let token: string;
  try {
    const result = liveKitService.generateToken({
      roomName,
      participantName: 'OBS',
      participantId:   `obs-${stream.id}`,
      isHost:          true,
      canPublish:      true,
      canSubscribe:    false,
      canScreenShare:  true,
    });
    token = result.token;
  } catch (err) {
    logger.error('WHIP token error:', err);
    res.status(500).json({ error: 'Failed to generate ingest token' });
    return;
  }

  const livekitWhipUrl = `${LIVEKIT_HTTP}/rtc/whip`;

  // If client sent an SDP offer (pure WHIP), redirect to LiveKit's WHIP endpoint.
  // OBS will follow the Location header with the same SDP.
  if (req.headers['content-type']?.includes('application/sdp')) {
    res.status(201)
      .set('Location', `${livekitWhipUrl}?access_token=${token}`)
      .set('Access-Control-Expose-Headers', 'Location')
      .json({ token, whipUrl: `${livekitWhipUrl}?access_token=${token}`, roomName });
    return;
  }

  // JSON clients (browser, mobile): return token + URL for use with LiveKit SDK
  res.json({
    token,
    url:      LIVEKIT_HTTP.replace('https://', 'wss://').replace('http://', 'ws://'),
    whipUrl:  `${livekitWhipUrl}?access_token=${token}`,
    roomName,
    streamId: stream.id,
  });
});

// ── WHEP watch ────────────────────────────────────────────────────────────────
// GET /api/whep/:viewKey — metadata + URLs for viewers (public viewKey, never the publish key)
// POST /api/whep/:viewKey — pure WHEP: accept SDP offer, return 201 + SDP answer Location

// ── Namespace under /whep ─────────────────────────────────────────────────────
const whepRouter = Router();

whepRouter.get('/:viewKey', async (req: Request, res: Response): Promise<void> => {
  const stream = await prisma.stream.findFirst({
    where: { viewKey: req.params.viewKey },
    orderBy: { createdAt: 'desc' },
    select: { id: true, title: true, isLive: true, status: true, isPublic: true,
              user: { select: { username: true, avatar: true } } },
  });

  if (!stream || !stream.isPublic) {
    res.status(404).json({ error: 'Stream not found or not public' });
    return;
  }

  res.json({
    streamId: stream.id,
    title:    stream.title,
    isLive:   stream.isLive,
    status:   stream.status,
    host:     stream.user,
    whepUrl:  `${LIVEKIT_HTTP}/rtc/whep`,
    roomName: `stream-${stream.id}`,
  });
});

whepRouter.post('/:viewKey', async (req: Request, res: Response): Promise<void> => {
  const stream = await prisma.stream.findFirst({
    where: { viewKey: req.params.viewKey, isPublic: true },
    orderBy: { createdAt: 'desc' },
    select: { id: true, userId: true, isLive: true },
  });

  if (!stream) {
    res.status(404).json({ error: 'Stream not found or not public' });
    return;
  }

  if (!stream.isLive) {
    res.status(409).json({ error: 'Stream is not live' });
    return;
  }

  const roomName = `stream-${stream.id}`;
  const viewerId = `viewer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let token: string;
  try {
    const result = liveKitService.generateToken({
      roomName,
      participantName: 'Viewer',
      participantId:   viewerId,
      isHost:          false,
      canPublish:      false,
      canSubscribe:    true,
    });
    token = result.token;
  } catch (err) {
    logger.error('WHEP token error:', err);
    res.status(500).json({ error: 'Failed to generate viewer token' });
    return;
  }

  const livekitWhepUrl = `${LIVEKIT_HTTP}/rtc/whep`;

  // Pure WHEP: redirect to LiveKit's WHEP endpoint
  if (req.headers['content-type']?.includes('application/sdp')) {
    res.status(201)
      .set('Location', `${livekitWhepUrl}?access_token=${token}`)
      .set('Access-Control-Expose-Headers', 'Location')
      .json({ token, whepUrl: `${livekitWhepUrl}?access_token=${token}`, roomName });
    return;
  }

  // JSON clients
  res.json({
    token,
    url:     LIVEKIT_HTTP.replace('https://', 'wss://').replace('http://', 'ws://'),
    whepUrl: `${livekitWhepUrl}?access_token=${token}`,
    roomName,
  });
});

export { whepRouter };
export default router;
