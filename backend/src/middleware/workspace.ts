import { Response, NextFunction } from 'express';
import { prisma } from '../server';
import { AuthRequest } from './auth';

export type WorkspaceAction =
  | 'workspace.delete'
  | 'workspace.billing'
  | 'member.invite'
  | 'member.remove'
  | 'member.role_change'
  | 'stream.create'
  | 'stream.edit'
  | 'stream.delete'
  | 'broadcast.manage'
  | 'stream.update_meta'
  | 'chat.moderate'
  | 'chat.alerts'
  | 'ad.trigger'
  | 'stage.produce'
  | 'analytics.view'
  | 'stream.view';

const ROLE_PERMISSIONS: Record<string, WorkspaceAction[]> = {
  owner: [
    'workspace.delete', 'workspace.billing',
    'member.invite', 'member.remove', 'member.role_change',
    'stream.create', 'stream.edit', 'stream.delete', 'broadcast.manage',
    'stream.update_meta', 'chat.moderate', 'chat.alerts', 'ad.trigger', 'stage.produce',
    'analytics.view', 'stream.view',
  ],
  admin: [
    'member.invite', 'member.remove', 'member.role_change',
    'stream.create', 'stream.edit', 'stream.delete', 'broadcast.manage',
    'stream.update_meta', 'chat.moderate', 'chat.alerts', 'ad.trigger', 'stage.produce',
    'analytics.view', 'stream.view',
  ],
  editor: [
    'stream.create', 'stream.edit', 'broadcast.manage', 'stage.produce',
    'stream.update_meta', 'analytics.view', 'stream.view',
  ],
  // Backstage control only: screen guests, order the stage, mute, queue media, alerts. No start/stop, delete, billing or team access.
  producer: [
    'stage.produce', 'stream.update_meta', 'chat.alerts',
    'analytics.view', 'stream.view',
  ],
  moderator: [
    'stream.update_meta', 'chat.moderate', 'chat.alerts', 'ad.trigger',
    'analytics.view', 'stream.view',
  ],
  viewer: ['analytics.view', 'stream.view'],
};

export async function hasPermission(
  userId: string,
  workspaceId: string,
  action: WorkspaceAction,
): Promise<boolean> {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  if (!member) return false;
  return ROLE_PERMISSIONS[member.role]?.includes(action) ?? false;
}

export async function getMemberRole(
  userId: string,
  workspaceId: string,
): Promise<string | null> {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  return member?.role ?? null;
}

/** Express middleware: looks up workspace by :slug param, checks userId has minRole or above */
export function requireWorkspaceAccess(requiredAction: WorkspaceAction) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const slug = req.params.slug || req.params.workspaceSlug;
    if (!slug) {
      res.status(400).json({ error: 'Workspace slug required' });
      return;
    }

    try {
      const workspace = await prisma.workspace.findUnique({
        where: { slug },
        select: { id: true, name: true, slug: true, plan: true },
      });

      if (!workspace) {
        res.status(404).json({ error: 'Workspace not found' });
        return;
      }

      const allowed = await hasPermission(req.user.id, workspace.id, requiredAction);
      if (!allowed) {
        res.status(403).json({ error: 'Insufficient permissions for this workspace' });
        return;
      }

      (req as any).workspace = workspace;
      next();
    } catch {
      res.status(500).json({ error: 'Internal server error' });
    }
  };
}

export async function logAudit(
  workspaceId: string,
  userId: string,
  action: string,
  metadata?: object,
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: { workspaceId, userId, action, metadata: metadata as any },
    });
  } catch {
    // audit failures must never break the main flow
  }
}

// The stream's owner, or a workspace member whose role allows backstage production, may run its stage.
export async function canProduceStream(
  userId: string,
  stream: { userId: string; workspaceId: string | null },
): Promise<boolean> {
  if (stream.userId === userId) return true;
  if (!stream.workspaceId) return false;
  return hasPermission(userId, stream.workspaceId, 'stage.produce');
}
