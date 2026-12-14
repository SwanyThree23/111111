import crypto from 'crypto';
import { prisma } from '../server';

export interface UserKeys { streamKey: string; viewKey: string }

const newStreamKey = () => crypto.randomBytes(16).toString('hex');
const newViewKey   = () => crypto.randomBytes(12).toString('hex');

// streamKey = secret publish credential. viewKey = public identifier safe for shared URLs.
export async function getOrCreateUserKeys(userId: string): Promise<UserKeys> {
  const read = () => prisma.user.findUnique({ where: { id: userId }, select: { streamKey: true, viewKey: true } });
  let u = await read();
  if (u?.streamKey && u.viewKey) return { streamKey: u.streamKey, viewKey: u.viewKey };

  // updateMany with null guards keep concurrent first calls from overwriting each other
  await prisma.user.updateMany({ where: { id: userId, streamKey: null }, data: { streamKey: newStreamKey() } });
  await prisma.user.updateMany({ where: { id: userId, viewKey: null },   data: { viewKey: newViewKey() } });
  u = await read();
  if (!u?.streamKey || !u.viewKey) throw new Error('Failed to provision stream keys');
  return { streamKey: u.streamKey, viewKey: u.viewKey };
}

export async function rotateStreamKey(userId: string): Promise<string> {
  const streamKey = newStreamKey();
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { streamKey, streamKeyIssuedAt: new Date() } }),
    prisma.stream.updateMany({ where: { userId }, data: { streamKey } }),
  ]);
  return streamKey;
}
