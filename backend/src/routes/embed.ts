import { Router, Request, Response } from 'express';
import { prisma } from '../server';
import { AccessToken } from 'livekit-server-sdk';

const router = Router();

const LK_API_KEY    = process.env.LIVEKIT_API_KEY    || '';
const LK_API_SECRET = process.env.LIVEKIT_API_SECRET || '';
const LK_URL        = process.env.LIVEKIT_URL        || '';

// GET /api/embed/:streamKey — public endpoint; returns WHEP URL + LiveKit viewer token
router.get('/:streamKey', async (req: Request, res: Response) => {
  const { streamKey } = req.params;

  const stream = await prisma.stream.findUnique({ where: { streamKey } });
  if (!stream || !stream.isLive) {
    return res.status(404).json({ error: stream ? 'Stream is not live' : 'Stream not found' });
  }

  const whepUrl = `${process.env.PUBLIC_API_URL || ''}/api/whep/${streamKey}`;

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
