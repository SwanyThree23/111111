import ffmpeg from 'fluent-ffmpeg';
import { prisma } from '../server';
import { decryptKey } from '../utils/encrypt';
import { logger } from '../config/logger';
import { notifyHost, notifyUser } from '../websocket';

export const MAX_GUEST_RELAYS_PER_STREAM = 10;

interface GuestRelay {
  command: ffmpeg.FfmpegCommand;
  stopping: boolean;
}

// streamId → (guest userId → relay process)
const relays = new Map<string, Map<string, GuestRelay>>();

export function rtmpInputUrl(streamKey: string): string {
  return `${process.env.RTMP_INGEST_URL || 'rtmp://localhost:1935/live'}/${streamKey}`;
}

function stopOne(streamId: string, userId: string): void {
  const m = relays.get(streamId);
  const r = m?.get(userId);
  if (!m || !r) return;
  r.stopping = true;
  m.delete(userId);
  if (m.size === 0) relays.delete(streamId);
  try { r.command.kill('SIGTERM'); } catch { /* already gone */ }
}

export function stopAllGuestRelays(streamId: string): void {
  const m = relays.get(streamId);
  if (!m) return;
  for (const userId of [...m.keys()]) stopOne(streamId, userId);
}

export function activeGuestRelayCount(streamId: string): number {
  return relays.get(streamId)?.size ?? 0;
}

async function startOne(streamId: string, streamKey: string, userId: string): Promise<void> {
  const dests = await prisma.streamDestination.findMany({ where: { userId, isActive: true } });
  const urls: string[] = [];
  for (const d of dests) {
    try { urls.push(`${d.rtmpBaseUrl}/${decryptKey(d.streamKeyEnc)}`); } catch { /* skip undecryptable */ }
  }
  if (urls.length === 0) return;

  const command = ffmpeg(rtmpInputUrl(streamKey)).inputOptions(['-re']);
  urls.forEach((u) => command.output(u).format('flv').videoCodec('copy').audioCodec('copy'));

  const relay: GuestRelay = { command, stopping: false };
  const fail = (err: Error) => {
    if (relay.stopping) return;
    // Never log err.message verbatim for URLs: ffmpeg errors can echo the destination key.
    logger.warn(`Guest relay for stream ${streamId} user ${userId} failed`);
    const m = relays.get(streamId);
    if (m?.get(userId) === relay) { m.delete(userId); if (m.size === 0) relays.delete(streamId); }
    notifyUser(streamId, userId, { type: 'guest_relay_status', active: false, error: true });
    notifyHost(streamId, { type: 'guest_relay_changed', userId, active: false });
  };
  command.on('error', fail);
  command.on('end', () => fail(new Error('ended')));
  command.on('start', () => {
    notifyUser(streamId, userId, { type: 'guest_relay_status', active: true });
    notifyHost(streamId, { type: 'guest_relay_changed', userId, active: true });
  });

  let m = relays.get(streamId);
  if (!m) { m = new Map(); relays.set(streamId, m); }
  m.set(userId, relay);
  command.run();
}

/**
 * Reconcile running guest relays with desired state:
 * stream LIVE + host allows guest destinations + guest approved & consented.
 * Idempotent; safe to call after any relevant change.
 */
export async function syncGuestRelays(streamId: string): Promise<void> {
  const stream = await prisma.stream.findUnique({
    where: { id: streamId },
    select: { id: true, status: true, allowGuestDestinations: true, streamKey: true },
  });
  if (!stream || stream.status !== 'LIVE' || !stream.allowGuestDestinations) {
    stopAllGuestRelays(streamId);
    return;
  }
  const wanted = await prisma.stageRequest.findMany({
    where: { streamId, status: 'approved', relayEnabled: true, userId: { not: null } },
    select: { userId: true },
    take: MAX_GUEST_RELAYS_PER_STREAM,
    orderBy: { requestedAt: 'asc' },
  });
  const wantedIds = new Set(wanted.map((w) => w.userId as string));
  for (const userId of [...(relays.get(streamId)?.keys() ?? [])]) {
    if (!wantedIds.has(userId)) stopOne(streamId, userId);
  }
  for (const userId of wantedIds) {
    if (!relays.get(streamId)?.has(userId)) {
      await startOne(streamId, stream.streamKey, userId).catch(() => logger.warn('Guest relay start failed'));
    }
  }
}

/** Restart one guest's relay (e.g. after they changed destinations). */
export async function restartGuestRelay(streamId: string, userId: string): Promise<void> {
  stopOne(streamId, userId);
  await syncGuestRelays(streamId);
}

/** After a user edits their destinations, restart any relay they currently run so changes apply. */
export async function refreshUserRelays(userId: string): Promise<void> {
  for (const [streamId, m] of relays) {
    if (m.has(userId)) await restartGuestRelay(streamId, userId);
  }
}

export interface CostreamCard {
  userId: string;
  username: string;
  avatar: string | null;
  channels: { platform: string; channelUrl: string | null }[];
  followers: number;
}

/** Public co-stream info for guests currently relaying (stage order). Never includes URLs of ingest or keys. */
export async function getCostreams(streamId: string, onlyActive = true): Promise<CostreamCard[]> {
  const rows = await prisma.stageRequest.findMany({
    where: { streamId, status: 'approved', relayEnabled: true, userId: { not: null } },
    orderBy: [{ pinned: 'desc' }, { position: 'asc' }, { requestedAt: 'asc' }],
    include: { user: { select: { id: true, username: true, avatar: true,
      streamDestinations: { where: { isActive: true }, select: { platform: true, channelUrl: true, followers: true } } } } },
  });
  const running = relays.get(streamId);
  return rows
    .filter((r) => r.user && (!onlyActive || running?.has(r.user.id)))
    .map((r) => ({
      userId: r.user!.id,
      username: r.user!.username,
      avatar: r.user!.avatar,
      channels: r.user!.streamDestinations.map((d) => ({ platform: d.platform, channelUrl: d.channelUrl })),
      followers: r.user!.streamDestinations.reduce((n, d) => n + (d.followers ?? 0), 0),
    }));
}

/** Count of guest channels currently live per stream (for Discover badges). */
export async function guestChannelCounts(streamIds: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const userToStream: [string, string][] = [];
  for (const sid of streamIds) for (const uid of relays.get(sid)?.keys() ?? []) userToStream.push([sid, uid]);
  if (!userToStream.length) return out;
  const dests = await prisma.streamDestination.groupBy({
    by: ['userId'], where: { userId: { in: userToStream.map(([, u]) => u) }, isActive: true }, _count: { _all: true },
  });
  const per = new Map(dests.map((d) => [d.userId, d._count._all]));
  for (const [sid, uid] of userToStream) out[sid] = (out[sid] ?? 0) + (per.get(uid) ?? 0);
  return out;
}
