import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../server';
import { streamManager } from '../services/stream-manager';
import { logger } from '../config/logger';

const router = Router();

function hookAuthorized(req: Request): boolean {
  const expected = process.env.RTMP_HOOK_TOKEN;
  if (!expected) return false; // hooks disabled until a token is configured
  const got = typeof req.query.token === 'string' ? req.query.token : '';
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// nginx-rtmp on_publish: HTTP 2xx allows, anything else rejects the publisher.
router.post('/on_publish', async (req: Request, res: Response): Promise<void> => {
  if (!hookAuthorized(req)) { res.status(403).send('forbidden'); return; }
  const name = typeof req.body?.name === 'string' ? req.body.name : '';
  const app = typeof req.body?.app === 'string' ? req.body.app : '';
  // The internal hls app is published to by the backend relay itself.
  if (app === 'hls') { res.status(200).send('ok'); return; }
  if (!name) { res.status(403).send('no key'); return; }
  try {
    const owner = await prisma.user.findUnique({ where: { streamKey: name }, select: { id: true } });
    if (!owner) { res.status(403).send('unknown key'); return; }
    streamManager.onIngestStart(name);
    res.status(200).send('ok');
  } catch (err) {
    logger.error('on_publish hook error');
    res.status(500).send('error');
  }
});

router.post('/on_publish_done', (req: Request, res: Response): void => {
  if (!hookAuthorized(req)) { res.status(403).send('forbidden'); return; }
  const name = typeof req.body?.name === 'string' ? req.body.name : '';
  const app = typeof req.body?.app === 'string' ? req.body.app : '';
  if (name && app !== 'hls') streamManager.onIngestEnd(name);
  res.status(200).send('ok');
});

export default router;
