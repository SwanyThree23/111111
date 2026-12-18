import { Router, Response } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '../server';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { requireWorkspaceAccess, hasPermission, getMemberRole, logAudit } from '../middleware/workspace';

const router = Router();

// ─── List workspaces for current user ────────────────────────────────────────
router.get('/mine', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: req.user!.id, acceptedAt: { not: null } },
      include: {
        workspace: {
          select: {
            id: true, name: true, slug: true, plan: true, logoUrl: true,
            _count: { select: { members: true, streams: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.json(memberships.map((m) => ({ ...m.workspace, role: m.role })));
  } catch {
    res.status(500).json({ error: 'Failed to list workspaces' });
  }
});

// ─── Create workspace ─────────────────────────────────────────────────────────
const createSchema = z.object({
  name: z.string().min(2).max(60),
  slug: z.string().min(2).max(40).regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, and hyphens'),
});

router.post('/', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    return;
  }

  const { name, slug } = parsed.data;

  try {
    const existing = await prisma.workspace.findUnique({ where: { slug } });
    if (existing) {
      res.status(409).json({ error: 'Slug already taken' });
      return;
    }

    const workspace = await prisma.workspace.create({
      data: {
        name,
        slug,
        members: {
          create: {
            userId: req.user!.id,
            role: 'owner',
            acceptedAt: new Date(),
          },
        },
      },
    });

    res.status(201).json(workspace);
  } catch {
    res.status(500).json({ error: 'Failed to create workspace' });
  }
});

// ─── Get workspace detail ─────────────────────────────────────────────────────
router.get('/:slug', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const workspace = await prisma.workspace.findUnique({
      where: { slug: req.params.slug },
      include: {
        _count: { select: { members: true, streams: true } },
      },
    });

    if (!workspace) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }

    const role = await getMemberRole(req.user!.id, workspace.id);
    if (!role) {
      res.status(403).json({ error: 'Not a member of this workspace' });
      return;
    }

    res.json({ ...workspace, role });
  } catch {
    res.status(500).json({ error: 'Failed to get workspace' });
  }
});

// ─── Update workspace ─────────────────────────────────────────────────────────
router.patch('/:slug', authenticateToken, requireWorkspaceAccess('stream.edit'), async (req: AuthRequest, res: Response): Promise<void> => {
  const { name, logoUrl } = req.body;
  const ws = (req as any).workspace;

  try {
    const updated = await prisma.workspace.update({
      where: { id: ws.id },
      data: { ...(name && { name }), ...(logoUrl !== undefined && { logoUrl }) },
    });

    await logAudit(ws.id, req.user!.id, 'workspace.updated', { name, logoUrl });
    res.json(updated);
  } catch {
    res.status(500).json({ error: 'Failed to update workspace' });
  }
});

// ─── List members ─────────────────────────────────────────────────────────────
router.get('/:slug/members', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug } });
    if (!workspace) { res.status(404).json({ error: 'Workspace not found' }); return; }

    const role = await getMemberRole(req.user!.id, workspace.id);
    if (!role) { res.status(403).json({ error: 'Not a member' }); return; }

    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId: workspace.id },
      include: {
        user: { select: { id: true, username: true, email: true, avatar: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.json(members);
  } catch {
    res.status(500).json({ error: 'Failed to list members' });
  }
});

// ─── Invite member ────────────────────────────────────────────────────────────
router.post('/:slug/members/invite', authenticateToken, requireWorkspaceAccess('member.invite'), async (req: AuthRequest, res: Response): Promise<void> => {
  const { email, role = 'viewer' } = req.body;
  if (!email) { res.status(400).json({ error: 'Email required' }); return; }
  if (!['admin', 'editor', 'producer', 'moderator', 'viewer'].includes(role)) { res.status(400).json({ error: 'Invalid role' }); return; }

  const ws = (req as any).workspace;

  try {
    const inviteToken = crypto.randomBytes(32).toString('hex');

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({ where: { email } });

    const member = await prisma.workspaceMember.upsert({
      where: existingUser
        ? { workspaceId_userId: { workspaceId: ws.id, userId: existingUser.id } }
        : { inviteToken },
      update: { role, inviteToken },
      create: {
        workspaceId: ws.id,
        userId: existingUser?.id ?? null,
        role,
        inviteEmail: email,
        inviteToken,
        acceptedAt: existingUser ? new Date() : null,
      },
    });

    await logAudit(ws.id, req.user!.id, 'member.invited', { email, role });
    res.status(201).json({ ...member, inviteToken: member.inviteToken });
  } catch {
    res.status(500).json({ error: 'Failed to invite member' });
  }
});

// ─── Accept invite ────────────────────────────────────────────────────────────
router.post('/invite/accept', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  const { token } = req.body;
  if (!token) { res.status(400).json({ error: 'Invite token required' }); return; }

  try {
    const invite = await prisma.workspaceMember.findUnique({ where: { inviteToken: token } });
    if (!invite) { res.status(404).json({ error: 'Invalid invite token' }); return; }
    if (invite.acceptedAt) { res.status(409).json({ error: 'Invite already accepted' }); return; }

    await prisma.workspaceMember.update({
      where: { id: invite.id },
      data: { userId: req.user!.id, acceptedAt: new Date(), inviteToken: null },
    });

    res.json({ workspaceId: invite.workspaceId });
  } catch {
    res.status(500).json({ error: 'Failed to accept invite' });
  }
});

// ─── Change member role ───────────────────────────────────────────────────────
router.patch('/:slug/members/:memberId/role', authenticateToken, requireWorkspaceAccess('member.role_change'), async (req: AuthRequest, res: Response): Promise<void> => {
  const { role } = req.body;
  const validRoles = ['owner', 'admin', 'editor', 'producer', 'moderator', 'viewer'];
  if (!validRoles.includes(role)) { res.status(400).json({ error: 'Invalid role' }); return; }

  const ws = (req as any).workspace;

  try {
    const member = await prisma.workspaceMember.findFirst({
      where: { id: req.params.memberId, workspaceId: ws.id },
    });
    if (!member) { res.status(404).json({ error: 'Member not found' }); return; }

    // Prevent demoting the last owner
    if (member.role === 'owner' && role !== 'owner') {
      const ownerCount = await prisma.workspaceMember.count({
        where: { workspaceId: ws.id, role: 'owner' },
      });
      if (ownerCount <= 1) {
        res.status(400).json({ error: 'Cannot demote the last owner' });
        return;
      }
    }

    const updated = await prisma.workspaceMember.update({
      where: { id: member.id },
      data: { role },
    });

    await logAudit(ws.id, req.user!.id, 'member.role_changed', {
      memberId: member.id, oldRole: member.role, newRole: role,
    });

    res.json(updated);
  } catch {
    res.status(500).json({ error: 'Failed to update role' });
  }
});

// ─── Remove member ────────────────────────────────────────────────────────────
router.delete('/:slug/members/:memberId', authenticateToken, requireWorkspaceAccess('member.remove'), async (req: AuthRequest, res: Response): Promise<void> => {
  const ws = (req as any).workspace;

  try {
    const member = await prisma.workspaceMember.findFirst({
      where: { id: req.params.memberId, workspaceId: ws.id },
    });
    if (!member) { res.status(404).json({ error: 'Member not found' }); return; }

    if (member.role === 'owner') {
      const ownerCount = await prisma.workspaceMember.count({ where: { workspaceId: ws.id, role: 'owner' } });
      if (ownerCount <= 1) {
        res.status(400).json({ error: 'Cannot remove the last owner' });
        return;
      }
    }

    await prisma.workspaceMember.delete({ where: { id: member.id } });
    await logAudit(ws.id, req.user!.id, 'member.removed', { memberId: member.id });
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

// ─── Audit log ────────────────────────────────────────────────────────────────
router.get('/:slug/audit-logs', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug } });
    if (!workspace) { res.status(404).json({ error: 'Workspace not found' }); return; }

    const allowed = await hasPermission(req.user!.id, workspace.id, 'analytics.view');
    if (!allowed) { res.status(403).json({ error: 'Not authorized' }); return; }

    const logs = await prisma.auditLog.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { username: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    res.json(logs);
  } catch {
    res.status(500).json({ error: 'Failed to get audit logs' });
  }
});

// ─── Workspace streams ────────────────────────────────────────────────────────
router.get('/:slug/streams', authenticateToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug } });
    if (!workspace) { res.status(404).json({ error: 'Workspace not found' }); return; }

    const role = await getMemberRole(req.user!.id, workspace.id);
    if (!role) { res.status(403).json({ error: 'Not a member' }); return; }

    const streams = await prisma.stream.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { username: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
    });

    res.json(streams);
  } catch {
    res.status(500).json({ error: 'Failed to get workspace streams' });
  }
});

export default router;
