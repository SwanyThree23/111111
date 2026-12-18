import { useState } from 'react';
import { UserPlus, Mail, Shield, Trash2, ChevronDown, Clock, CheckCircle } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { RoleGate } from '@/components/RoleGate';
import { WorkspaceMember, WorkspaceRole } from '@/types';
import api from '@/utils/api';

const ROLE_COLORS: Record<WorkspaceRole, string> = {
  owner:     'text-gold border-gold/40 bg-gold/10',
  admin:     'text-purple-300 border-purple-400/40 bg-purple-900/20',
  editor:    'text-blue-300 border-blue-400/40 bg-blue-900/20',
  producer:  'text-orange-300 border-orange-400/40 bg-orange-900/20',
  moderator: 'text-green-300 border-green-400/40 bg-green-900/20',
  viewer:    'text-white/50 border-white/20 bg-white/5',
};

const ROLES: WorkspaceRole[] = ['owner', 'admin', 'editor', 'producer', 'moderator', 'viewer'];

export default function TeamPage() {
  const { workspace, members, myRole, refreshWorkspace } = useWorkspace();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('viewer');
  const [inviting, setInviting] = useState(false);
  const [inviteErr, setInviteErr] = useState('');
  const [inviteSuccess, setInviteSuccess] = useState('');

  if (!workspace) return null;

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteErr(''); setInviteSuccess('');
    setInviting(true);
    try {
      const { data } = await api.post(`/workspaces/${workspace.slug}/members/invite`, {
        email: inviteEmail, role: inviteRole,
      });
      setInviteSuccess(`Invite sent to ${inviteEmail}. Token: ${data.inviteToken?.slice(0, 8)}...`);
      setInviteEmail('');
      await refreshWorkspace();
    } catch (ex: any) {
      setInviteErr(ex?.response?.data?.error || 'Failed to send invite');
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (member: WorkspaceMember, newRole: WorkspaceRole) => {
    try {
      await api.patch(`/workspaces/${workspace.slug}/members/${member.id}/role`, { role: newRole });
      await refreshWorkspace();
    } catch (ex: any) {
      alert(ex?.response?.data?.error || 'Failed to change role');
    }
  };

  const handleRemove = async (member: WorkspaceMember) => {
    if (!confirm(`Remove ${member.user?.username || member.inviteEmail} from this workspace?`)) return;
    try {
      await api.delete(`/workspaces/${workspace.slug}/members/${member.id}`);
      await refreshWorkspace();
    } catch (ex: any) {
      alert(ex?.response?.data?.error || 'Failed to remove member');
    }
  };

  const accepted = members.filter((m) => m.acceptedAt);
  const pending  = members.filter((m) => !m.acceptedAt);

  return (
    <div className="max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Team</h1>
          <p className="text-white/40 text-sm mt-1">{accepted.length} member{accepted.length !== 1 ? 's' : ''} · {pending.length} pending</p>
        </div>
        <RoleGate action="member.invite">
          <button
            onClick={() => setInviteOpen(!inviteOpen)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-burgundy hover:bg-burgundy-dark text-white font-semibold text-sm transition"
          >
            <UserPlus className="w-4 h-4" />
            Invite Member
          </button>
        </RoleGate>
      </div>

      {/* Invite form */}
      {inviteOpen && (
        <div
          className="mb-6 p-5 rounded-2xl border border-white/10"
          style={{ background: 'rgba(255,255,255,0.03)' }}
        >
          <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
            <Mail className="w-4 h-4 text-gold" /> Invite by email
          </h2>
          <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@example.com"
              required
              className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30
                         focus:outline-none focus:border-gold/40 text-sm"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
              className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm
                         focus:outline-none focus:border-gold/40"
            >
              {ROLES.filter((r) => r !== 'owner' || myRole === 'owner').map((r) => (
                <option key={r} value={r} className="bg-obsidian">{r}</option>
              ))}
            </select>
            <button
              type="submit"
              disabled={inviting}
              className="px-5 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-dark text-white font-semibold text-sm transition disabled:opacity-50"
            >
              {inviting ? 'Sending…' : 'Send Invite'}
            </button>
          </form>
          {inviteErr && <p className="mt-2 text-red-400 text-xs">{inviteErr}</p>}
          {inviteSuccess && <p className="mt-2 text-green-400 text-xs">{inviteSuccess}</p>}
        </div>
      )}

      {/* Members table */}
      <div className="rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
        <div className="px-5 py-3 border-b border-white/10 flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-green-400" />
          <span className="text-sm font-semibold text-white">Active Members</span>
          <span className="ml-auto text-xs text-white/30">{accepted.length}</span>
        </div>
        {accepted.map((member) => (
          <MemberRow
            key={member.id}
            member={member}
            myRole={myRole}
            workspaceSlug={workspace.slug}
            onRoleChange={handleRoleChange}
            onRemove={handleRemove}
          />
        ))}
        {accepted.length === 0 && (
          <p className="px-5 py-4 text-sm text-white/30">No active members yet.</p>
        )}
      </div>

      {pending.length > 0 && (
        <div className="mt-4 rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
          <div className="px-5 py-3 border-b border-white/10 flex items-center gap-2">
            <Clock className="w-4 h-4 text-yellow-400" />
            <span className="text-sm font-semibold text-white">Pending Invites</span>
            <span className="ml-auto text-xs text-white/30">{pending.length}</span>
          </div>
          {pending.map((member) => (
            <div key={member.id} className="flex items-center gap-4 px-5 py-3.5 border-b border-white/5 last:border-0">
              <div className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center">
                <Mail className="w-4 h-4 text-white/30" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white/70 truncate">{member.inviteEmail || '—'}</p>
                <p className="text-xs text-white/30 font-mono">Invited {new Date(member.invitedAt).toLocaleDateString()}</p>
              </div>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${ROLE_COLORS[member.role]}`}>
                {member.role}
              </span>
              <RoleGate action="member.remove">
                <button
                  onClick={() => handleRemove(member)}
                  className="p-1.5 rounded-lg hover:bg-red-900/30 text-white/30 hover:text-red-400 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </RoleGate>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MemberRow({ member, myRole, workspaceSlug, onRoleChange, onRemove }: {
  member: WorkspaceMember;
  myRole: WorkspaceRole | null;
  workspaceSlug: string;
  onRoleChange: (m: WorkspaceMember, r: WorkspaceRole) => void;
  onRemove: (m: WorkspaceMember) => void;
}) {
  const [roleOpen, setRoleOpen] = useState(false);
  const canManage = myRole === 'owner' || myRole === 'admin';
  const isMe = false; // could check against auth user id

  return (
    <div className="flex items-center gap-4 px-5 py-3.5 border-b border-white/5 last:border-0 hover:bg-white/2 transition">
      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-burgundy to-gold/60 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
        {member.user?.username?.[0]?.toUpperCase() || '?'}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">
          {member.user?.username || member.inviteEmail || 'Unknown'}
        </p>
        <p className="text-xs text-white/40 font-mono truncate">{member.user?.email}</p>
      </div>

      {/* Role badge / dropdown */}
      {canManage && !isMe ? (
        <div className="relative">
          <button
            onClick={() => setRoleOpen(!roleOpen)}
            className={`flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-full border transition hover:opacity-80 ${ROLE_COLORS[member.role]}`}
          >
            <Shield className="w-3 h-3" />
            {member.role}
            <ChevronDown className="w-3 h-3" />
          </button>
          {roleOpen && (
            <div
              className="absolute right-0 mt-1 z-20 py-1 rounded-xl border border-white/10 shadow-2xl min-w-[120px]"
              style={{ background: '#16162a' }}
            >
              {ROLES.map((r) => (
                <button
                  key={r}
                  onClick={() => { onRoleChange(member, r); setRoleOpen(false); }}
                  className={`w-full px-3 py-1.5 text-left text-xs hover:bg-white/5 transition ${
                    r === member.role ? 'text-gold' : 'text-white/70'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${ROLE_COLORS[member.role]}`}>
          {member.role}
        </span>
      )}

      <RoleGate action="member.remove">
        {member.role !== 'owner' && (
          <button
            onClick={() => onRemove(member)}
            className="p-1.5 rounded-lg hover:bg-red-900/30 text-white/20 hover:text-red-400 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </RoleGate>
    </div>
  );
}
