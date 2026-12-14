import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { uploadChunk, presignDownload, BUCKET } from '../utils/s3';
import { logger } from '../config/logger';

const router = Router();

// 150 MB max per chunk — 5 min of 1080p webm is typically 20–80 MB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 150 * 1024 * 1024 },
});

// ── POST /api/recordings/chunk ─────────────────────────────────────────────
// Called by the guest's (or host's) browser every 5 minutes with a MediaRecorder blob.
// The host can upload on behalf of a guest (they receive the guest's WebRTC stream).
router.post('/chunk', authenticateToken, upload.single('chunk'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId, guestUserId, guestName, sessionId, chunkIndex, durationMs } = req.body as Record<string, string>;
    const file = req.file;

    if (!file || !streamId || !guestUserId || !sessionId || chunkIndex === undefined) {
      return res.status(400).json({ error: 'Missing required fields: chunk, streamId, guestUserId, sessionId, chunkIndex' });
    }

    // Uploader must own the stream (host uploads guest recordings) or be the guest themselves
    const caller = req.user!;
    const stream = await prisma.stream.findFirst({ where: { id: streamId, userId: caller.id } });
    const isGuest = caller.id === guestUserId;

    if (!stream && !isGuest) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const idx = parseInt(chunkIndex, 10);
    const s3Key = `recordings/${streamId}/${guestUserId}/${sessionId}/${String(idx).padStart(4, '0')}.webm`;

    await uploadChunk(s3Key, file.buffer, file.mimetype || 'video/webm');

    await prisma.guestRecording.create({
      data: {
        streamId,
        guestUserId,
        guestName: guestName || '',
        sessionId,
        chunkIndex: idx,
        s3Key,
        s3Bucket: BUCKET,
        durationMs: parseInt(durationMs || '0', 10),
        sizeBytes:  file.size,
        status: 'done',
      },
    });

    res.json({ ok: true, s3Key });
  } catch (err) {
    logger.error('Recording chunk upload failed', err);
    next(err);
  }
});

// ── GET /api/recordings/:streamId ─────────────────────────────────────────
// Host retrieves all recordings grouped by guest, with presigned download URLs.
router.get('/:streamId', authenticateToken, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const caller = req.user!;
    const { streamId } = req.params;

    const stream = await prisma.stream.findFirst({ where: { id: streamId, userId: caller.id } });
    if (!stream) return res.status(403).json({ error: 'Forbidden' });

    const rows = await prisma.guestRecording.findMany({
      where: { streamId },
      orderBy: [{ guestUserId: 'asc' }, { chunkIndex: 'asc' }],
    });

    // Group by guestUserId and attach presigned URLs
    const byGuest = new Map<string, {
      guestUserId: string;
      guestName: string;
      sessionId: string;
      chunks: { chunkIndex: number; durationMs: number; sizeBytes: number; url: string }[];
    }>();

    for (const row of rows) {
      let entry = byGuest.get(row.guestUserId);
      if (!entry) {
        entry = { guestUserId: row.guestUserId, guestName: row.guestName, sessionId: row.sessionId, chunks: [] };
        byGuest.set(row.guestUserId, entry);
      }
      let url = '';
      try { url = await presignDownload(row.s3Key); } catch { url = ''; }
      entry.chunks.push({ chunkIndex: row.chunkIndex, durationMs: row.durationMs, sizeBytes: row.sizeBytes, url });
    }

    res.json({ recordings: Array.from(byGuest.values()) });
  } catch (err) {
    next(err);
  }
});

export default router;
