import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticateToken, optionalAuth, AuthRequest } from '../middleware/auth';
import { canProduceStream } from '../middleware/workspace';
import { broadcastPoll } from '../websocket';
import { tally, winnerIndex } from '../utils/poll';

const router = Router();

const stream_select = { id: true, userId: true, workspaceId: true, isPublic: true } as const;
const loadStream = (id: string) => prisma.stream.findUnique({ where: { id }, select: stream_select });

type PollRow = { id: string; question: string; options: unknown; status: string; pinned: boolean; createdAt: Date; closedAt: Date | null };

// Public snapshot: question, options, live counts, newest voters (for the avatar stack). No per-voter choices.
async function snapshot(poll: PollRow) {
  const options = (poll.options as string[]) ?? [];
  const [votes, recent] = await Promise.all([
    prisma.pollVote.findMany({ where: { pollId: poll.id }, select: { optionIndex: true } }),
    prisma.pollVote.findMany({ where: { pollId: poll.id }, orderBy: { createdAt: 'desc' }, take: 8, select: { userId: true } }),
  ]);
  const users = recent.length ? await prisma.user.findMany({ where: { id: { in: recent.map((r) => r.userId) } }, select: { id: true, username: true, avatar: true } }) : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  const counts = tally(options.length, votes);
  return {
    id: poll.id, question: poll.question, options, status: poll.status, pinned: poll.pinned,
    createdAt: poll.createdAt, closedAt: poll.closedAt,
    counts, total: votes.length, winner: winnerIndex(counts),
    recentVoters: recent.flatMap((r) => { const u = byId.get(r.userId); return u ? [{ username: u.username, avatar: u.avatar }] : []; }),
  };
}

// The poll the audience should see now: the open one, else a pinned result.
async function currentPoll(streamId: string) {
  const open = await prisma.poll.findFirst({ where: { streamId, status: 'OPEN' }, orderBy: { createdAt: 'desc' } });
  const poll = open ?? await prisma.poll.findFirst({ where: { streamId, status: 'CLOSED', pinned: true }, orderBy: { createdAt: 'desc' } });
  return poll ? snapshot(poll) : null;
}

async function requireProducer(req: AuthRequest, res: Response) {
  const stream = await loadStream(req.params.streamId);
  if (!stream) { res.status(404).json({ error: 'Stream not found' }); return null; }
  if (!(await canProduceStream(req.user!.id, stream))) { res.status(403).json({ error: 'Forbidden' }); return null; }
  return stream;
}

// GET /api/polls/:streamId — current poll (public rooms; owner/crew for private)
router.get('/:streamId', optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await loadStream(req.params.streamId);
    if (!stream) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!stream.isPublic && !(req.user && await canProduceStream(req.user.id, stream))) { res.status(404).json({ error: 'Stream not found' }); return; }
    const poll = await currentPoll(stream.id);
    let myVote: number | null = null;
    if (poll && req.user) {
      const v = await prisma.pollVote.findUnique({ where: { pollId_userId: { pollId: poll.id, userId: req.user.id } }, select: { optionIndex: true } });
      myVote = v?.optionIndex ?? null;
    }
    res.json({ poll, myVote });
    return;
  } catch { res.status(500).json({ error: 'Failed to load poll' }); return; }
});

const createSchema = z.object({
  question: z.string().trim().min(3).max(140),
  options: z.array(z.string().trim().min(1).max(60)).min(2).max(6),
});

async function openPoll(streamId: string, question: string, options: string[]) {
  // One open poll at a time: close (and unpin) whatever is running.
  await prisma.poll.updateMany({ where: { streamId, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
  await prisma.poll.updateMany({ where: { streamId, pinned: true }, data: { pinned: false } });
  const poll = await prisma.poll.create({ data: { streamId, question, options } });
  const snap = await snapshot(poll);
  broadcastPoll(streamId, snap);
  return snap;
}

// POST /api/polls/:streamId — host/producer starts a poll
router.post('/:streamId', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await requireProducer(req, res); if (!stream) return;
    const { question, options } = createSchema.parse(req.body);
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) { res.status(400).json({ error: 'Options must be different' }); return; }
    res.status(201).json({ poll: await openPoll(stream.id, question, options) });
    return;
  } catch (e) {
    if (e instanceof z.ZodError) { res.status(400).json({ error: 'A question (3–140 chars) and 2–6 options (1–60 chars) are required' }); return; }
    res.status(500).json({ error: 'Failed to start poll' }); return;
  }
});

// POST /api/polls/:streamId/rerun — republish the most recent poll's question and options
router.post('/:streamId/rerun', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await requireProducer(req, res); if (!stream) return;
    const last = await prisma.poll.findFirst({ where: { streamId: stream.id }, orderBy: { createdAt: 'desc' } });
    if (!last) { res.status(404).json({ error: 'No previous poll to re-run' }); return; }
    res.status(201).json({ poll: await openPoll(stream.id, last.question, last.options as string[]) });
    return;
  } catch { res.status(500).json({ error: 'Failed to re-run poll' }); return; }
});

// POST /api/polls/:streamId/close — end voting (result can then be pinned)
router.post('/:streamId/close', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await requireProducer(req, res); if (!stream) return;
    const open = await prisma.poll.findFirst({ where: { streamId: stream.id, status: 'OPEN' }, orderBy: { createdAt: 'desc' } });
    if (!open) { res.status(404).json({ error: 'No open poll' }); return; }
    const closed = await prisma.poll.update({ where: { id: open.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    const snap = await snapshot(closed);
    broadcastPoll(stream.id, await currentPoll(stream.id) ?? snap);
    res.json({ poll: snap });
    return;
  } catch { res.status(500).json({ error: 'Failed to close poll' }); return; }
});

// PUT /api/polls/:streamId/:pollId/pin — show (or hide) a closed poll's result on the stage
router.put('/:streamId/:pollId/pin', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await requireProducer(req, res); if (!stream) return;
    const { pinned } = z.object({ pinned: z.boolean() }).parse(req.body);
    const poll = await prisma.poll.findFirst({ where: { id: req.params.pollId, streamId: stream.id } });
    if (!poll) { res.status(404).json({ error: 'Poll not found' }); return; }
    if (pinned && poll.status !== 'CLOSED') { res.status(409).json({ error: 'Close the poll before pinning its result' }); return; }
    await prisma.poll.updateMany({ where: { streamId: stream.id, pinned: true }, data: { pinned: false } });
    if (pinned) await prisma.poll.update({ where: { id: poll.id }, data: { pinned: true } });
    broadcastPoll(stream.id, await currentPoll(stream.id));
    res.json({ ok: true });
    return;
  } catch { res.status(400).json({ error: 'Invalid request' }); return; }
});

// POST /api/polls/:streamId/vote — signed-in viewers vote (changing your vote is allowed while open)
router.post('/:streamId/vote', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { optionIndex } = z.object({ optionIndex: z.number().int().min(0).max(5) }).parse(req.body);
    const stream = await loadStream(req.params.streamId);
    if (!stream || (!stream.isPublic && !(await canProduceStream(req.user!.id, stream)))) { res.status(404).json({ error: 'Stream not found' }); return; }
    const poll = await prisma.poll.findFirst({ where: { streamId: stream.id, status: 'OPEN' }, orderBy: { createdAt: 'desc' } });
    if (!poll) { res.status(409).json({ error: 'No poll is open' }); return; }
    if (optionIndex >= ((poll.options as string[]).length)) { res.status(400).json({ error: 'Invalid option' }); return; }
    await prisma.pollVote.upsert({
      where: { pollId_userId: { pollId: poll.id, userId: req.user!.id } },
      create: { pollId: poll.id, userId: req.user!.id, optionIndex },
      update: { optionIndex, createdAt: new Date() },
    });
    const snap = await snapshot(poll);
    broadcastPoll(stream.id, snap);
    res.json({ poll: snap, myVote: optionIndex });
    return;
  } catch { res.status(400).json({ error: 'Invalid vote' }); return; }
});

// GET /api/polls/:streamId/history — past polls with final splits (host/producer)
router.get('/:streamId/history', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const stream = await requireProducer(req, res); if (!stream) return;
    const polls = await prisma.poll.findMany({ where: { streamId: stream.id }, orderBy: { createdAt: 'desc' }, take: 30 });
    const out = [];
    for (const p of polls) out.push(await snapshot(p));
    res.json({ polls: out.map((p) => ({ ...p, recentVoters: undefined })) });
    return;
  } catch { res.status(500).json({ error: 'Failed to load history' }); return; }
});

export default router;
