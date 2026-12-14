import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Radio, Users, Video, TrendingUp, Clock, Eye, Shield, ChevronRight } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { Stream, AuditLog } from '@/types';
import api from '@/utils/api';

export default function WorkspaceOverview() {
  const { workspace, members, myRole } = useWorkspace();
  const [streams, setStreams] = useState<Stream[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!workspace) return;
    Promise.all([
      api.get(`/workspaces/${workspace.slug}/streams`),
      api.get(`/workspaces/${workspace.slug}/audit-logs`).catch(() => ({ data: [] })),
    ]).then(([streamsRes, logsRes]) => {
      setStreams(streamsRes.data);
      setAuditLogs(logsRes.data);
    }).finally(() => setLoading(false));
  }, [workspace]);

  if (!workspace || loading) {
    return (
      <div className="grid grid-cols-12 gap-4 animate-pulse">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="col-span-12 sm:col-span-6 lg:col-span-3 h-28 rounded-2xl bg-white/5" />
        ))}
      </div>
    );
  }

  const liveStreams   = streams.filter((s) => s.isLive || s.status === 'LIVE');
  const totalViewers  = liveStreams.reduce((acc, s) => acc + (s.currentViewers ?? 0), 0);
  const recentStreams = streams.slice(0, 5);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">{workspace.name}</h1>
        <p className="text-white/40 text-sm mt-1 flex items-center gap-2">
          <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
            myRole === 'owner' ? 'border-gold/40 text-gold' :
            myRole === 'admin' ? 'border-purple-400/40 text-purple-300' :
            'border-white/20 text-white/40'
          }`}>{myRole}</span>
          {workspace.plan} plan
        </p>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon={<Radio className="w-5 h-5 text-red-400" />} label="Live Now"
          value={String(liveStreams.length)} accent={liveStreams.length > 0} />
        <StatCard icon={<Eye className="w-5 h-5 text-blue-400" />} label="Viewers"
          value={String(totalViewers)} />
        <StatCard icon={<Video className="w-5 h-5 text-purple-400" />} label="Total Streams"
          value={String(streams.length)} />
        <StatCard icon={<Users className="w-5 h-5 text-green-400" />} label="Team Members"
          value={String(members.length)} />
      </div>

      <div className="grid grid-cols-12 gap-6">
        {/* NOW LIVE */}
        {liveStreams.length > 0 && (
          <div className="col-span-12 rounded-2xl border border-red-500/30 bg-red-900/10 p-4">
            <div className="flex items-center gap-2 mb-3">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-sm font-semibold text-red-400">NOW LIVE</span>
            </div>
            <div className="flex flex-wrap gap-3">
              {liveStreams.map((s) => (
                <Link
                  key={s.id}
                  to={`/streams/${s.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition"
                >
                  <span className="text-sm font-semibold text-white">{s.title}</span>
                  <span className="text-xs text-white/40 font-mono flex items-center gap-1">
                    <Eye className="w-3 h-3" /> {s.currentViewers ?? 0}
                  </span>
                  <ChevronRight className="w-4 h-4 text-white/30" />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Recent streams */}
        <div className="col-span-12 lg:col-span-7">
          <div className="rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <div className="flex items-center gap-2 px-5 py-3 border-b border-white/10">
              <TrendingUp className="w-4 h-4 text-gold" />
              <span className="text-sm font-semibold text-white">Recent Streams</span>
            </div>
            {recentStreams.length === 0 && (
              <p className="px-5 py-6 text-sm text-white/30 text-center">No streams yet. <Link to="/go-live" className="text-gold hover:underline">Go live</Link></p>
            )}
            {recentStreams.map((s) => (
              <Link
                key={s.id}
                to={`/streams/${s.id}`}
                className="flex items-center gap-4 px-5 py-3.5 border-b border-white/5 last:border-0 hover:bg-white/2 transition"
              >
                <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center flex-shrink-0">
                  {s.isLive ? <Radio className="w-4 h-4 text-red-400" /> : <Video className="w-4 h-4 text-white/30" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{s.title}</p>
                  <p className="text-xs text-white/40 font-mono">
                    {s.isLive ? 'LIVE' : s.status} · {s.user?.username || '—'}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-xs text-white/30">
                  <Eye className="w-3 h-3" /> {s.currentViewers ?? 0}
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Audit feed */}
        <div className="col-span-12 lg:col-span-5">
          <div className="rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <div className="flex items-center gap-2 px-5 py-3 border-b border-white/10">
              <Shield className="w-4 h-4 text-purple-400" />
              <span className="text-sm font-semibold text-white">Recent Activity</span>
            </div>
            {auditLogs.length === 0 && (
              <p className="px-5 py-6 text-sm text-white/30 text-center">No activity yet</p>
            )}
            {auditLogs.slice(0, 10).map((log) => (
              <div key={log.id} className="flex items-start gap-3 px-4 py-3 border-b border-white/5 last:border-0">
                <div className="w-6 h-6 rounded-full bg-white/5 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-[10px] font-bold text-white/40">
                    {log.user?.username?.[0]?.toUpperCase() || '?'}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-white/70">
                    <span className="font-semibold text-white/90">{log.user?.username}</span>{' '}
                    {formatAction(log.action)}
                  </p>
                  <p className="text-[10px] text-white/30 font-mono flex items-center gap-1 mt-0.5">
                    <Clock className="w-2.5 h-2.5" />
                    {new Date(log.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, accent = false }: {
  icon: React.ReactNode; label: string; value: string; accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${accent ? 'border-red-500/30 bg-red-900/10' : 'border-white/10'}`}
      style={accent ? {} : { background: 'rgba(255,255,255,0.02)' }}
    >
      <div className="flex items-center gap-2 mb-2">
        {icon}
        <span className="text-xs font-mono text-white/40 uppercase tracking-wider">{label}</span>
      </div>
      <p className="text-3xl font-bold text-white">{value}</p>
    </div>
  );
}

function formatAction(action: string): string {
  const map: Record<string, string> = {
    'member.invited': 'invited a member',
    'member.removed': 'removed a member',
    'member.role_changed': 'changed a member role',
    'workspace.updated': 'updated workspace settings',
    'stream.title_updated': 'updated stream title',
    'ad.trigger': 'triggered an ad break',
  };
  return map[action] ?? action.replace(/\./g, ' ');
}
