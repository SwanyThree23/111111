import { Router, Request, Response } from 'express';
import { prisma } from '../server';
import { AccessToken } from 'livekit-server-sdk';

const router = Router();

const LK_API_KEY    = process.env.LIVEKIT_API_KEY    || '';
const LK_API_SECRET = process.env.LIVEKIT_API_SECRET || '';
const LK_URL        = process.env.LIVEKIT_URL        || '';

// GET /api/embed/:viewKey/info — resolves a public viewKey to a streamId (works before going live; used by the alert overlay)
router.get('/:viewKey/info', async (req: Request, res: Response) => {
  const stream = await prisma.stream.findFirst({ where: { viewKey: req.params.viewKey }, orderBy: { createdAt: 'desc' }, select: { id: true } });
  if (!stream) return res.status(404).json({ error: 'Stream not found' });
  res.json({ streamId: stream.id });
});

// GET /api/embed/:viewKey — public endpoint; returns WHEP URL + LiveKit viewer token.
// Keyed by viewKey, never the secret publish key (streamKey).
router.get('/:viewKey', async (req: Request, res: Response) => {
  const { viewKey } = req.params;

  const stream = await prisma.stream.findFirst({ where: { viewKey }, orderBy: { createdAt: 'desc' } });
  if (!stream || !stream.isPublic || !stream.isLive) {
    return res.status(404).json({ error: stream && stream.isPublic ? 'Stream is not live' : 'Stream not found' });
  }

  const whepUrl = `${process.env.PUBLIC_API_URL || ''}/api/whep/${viewKey}`;

  // Generate a short-lived anonymous viewer token for LiveKit
  let livekitToken = '';
  if (LK_API_KEY && LK_API_SECRET) {
    const at = new AccessToken(LK_API_KEY, LK_API_SECRET, {
      identity:  `viewer-embed-${Date.now()}`,
      ttl:       '4h',
    });
    at.addGrant({ roomJoin: true, room: stream.id, canPublish: false, canSubscribe: true });
    livekitToken = await at.toJwt();
  }

  res.json({
    streamId:    stream.id,
    title:       stream.title,
    whepUrl,
    livekitUrl:  LK_URL,
    livekitToken,
    isLive:      stream.isLive,
  });
});

export default router;
