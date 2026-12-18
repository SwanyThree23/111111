import { prisma } from '../server';
import { logger } from '../config/logger';

// Signed-in viewers only. Anonymous viewers are counted in the live total but never stored per person.
export async function openViewerSession(streamId: string, userId: string): Promise<string | null> {
  try {
    const row = await prisma.viewerSession.create({ data: { streamId, userId }, select: { id: true } });
    return row.id;
  } catch (err) {
    // Stream may not exist (bad id from a client); never let analytics break a subscription.
    logger.debug?.('openViewerSession failed', err);
    return null;
  }
}

export function closeViewerSession(sessionId: string | undefined): void {
  if (!sessionId) return;
  prisma.viewerSession.updateMany({ where: { id: sessionId, leftAt: null }, data: { leftAt: new Date() } })
    .catch(() => { /* ignore */ });
}

// After a crash/restart, sessions left open have no known end: close them at their start (counts as a visit, 0s watched).
export async function closeOrphanedViewerSessions(): Promise<void> {
  try {
    await prisma.$executeRaw`UPDATE "ViewerSession" SET "leftAt" = "joinedAt" WHERE "leftAt" IS NULL`;
  } catch (err) {
    logger.warn('closeOrphanedViewerSessions failed', err);
  }
}
