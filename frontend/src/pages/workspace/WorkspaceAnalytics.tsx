import { useState, useEffect } from 'react';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, LineChart, Line,
} from 'recharts';
import {
  BarChart3, Users, Radio, TrendingUp, Zap, MessageSquare,
  DollarSign, Eye, ChevronDown, ChevronUp, Award,
} from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import api from '@/utils/api';

interface WorkspaceAnalyticsData {
  workspace: { id: string; name: string; slug: string };
  summary: {
    totalStreams: number;
    liveStreams: number;
    peakViewers: number;
    avgViewers: number;
    totalChatMessages: number;
    totalRevenue: number;
    totalTips: number;
  };
  viewerTrend: { date: string; avgViewers: number }[];
  topStreams: {
    id: string; title: string; username: string; isLive: boolean;
    startedAt: string | null; endedAt: string | null;
    peakViewers: number; avgViewers: number; chatMessages: number; revenue: number;
    category: string | null;
  }[];
  memberActivity: {
    userId: string | null; username: string; avatar: string | null;
    role: string; streamCount: number;
  }[];
}

const TOOLTIP_STYLE = {
  backgroundColor: '#12121C',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: '12px',
  color: '#ffffff',
  fontFamily: 'IBM Plex Mono',
  fontSize: '11px',
};

function usd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function dur(start: string | null, end: string | null) {
  if (!start) return '—';
  const ms = (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

type SortKey = 'peakViewers' | 'avgViewers' | 'chatMessages' | 'revenue';

export default function WorkspaceAnalytics() {
  const { workspace } = useWorkspace();
  const [data, setData] = useState<WorkspaceAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'streams' | 'audience' | 'team'>('overview');
  const [sortKey, setSortKey] = useState<SortKey>('peakViewers');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    if (!workspace) return;
    setLoading(true);
    api.get(`/analytics/workspace/${workspace.slug}`)
      .then((r) => setData(r.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [workspace?.slug]);

  if (!workspace) return null;

  const TABS = [
    { id: 'overview',  label: 'Overview',    icon: BarChart3 },
    { id: 'streams',   label: 'Streams',     icon: Radio },
    { id: 'audience',  label: 'Audience',    icon: Users },
    { id: 'team',      label: 'Team',        icon: Award },
  ] as const;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else { setSortKey(key); setSortAsc(false); }
  };

  const sortedStreams = data
    ? [...data.topStreams].sort((a, b) => {
        const diff = a[sortKey] - b[sortKey];
        return sortAsc ? diff : -diff;
      })
    : [];

  const SortIcon = ({ k }: { k: SortKey }) =>
    sortKey === k
      ? (sortAsc ? <ChevronUp className="w-3 h-3 inline ml-1" /> : <ChevronDown className="w-3 h-3 inline ml-1" />)
      : null;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-blue-400" /> Analytics
          </h1>
          <p className="text-white/40 text-sm mt-1">Workspace performance for {workspace.name}</p>
        </div>
        {data?.summary.liveStreams ? (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-900/30 border border-red-500/30 text-xs text-red-300 font-semibold">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            {data.summary.liveStreams} Live Now
          </div>
        ) : null}
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {loading
          ? [...Array(4)].map((_, i) => <div key={i} className="h-24 rounded-2xl bg-white/5 animate-pulse" />)
          : [
              { label: 'Total Streams',   value: data?.summary.totalStreams ?? 0,     sub: `${data?.summary.liveStreams ?? 0} live now`,           icon: Radio,        cls: 'text-burgundy-light' },
              { label: 'Peak Viewers',    value: data?.summary.peakViewers ?? 0,      sub: `${data?.summary.avgViewers ?? 0} avg`,                 icon: Eye,          cls: 'text-blue-400' },
              { label: 'Chat Messages',   value: (data?.summary.totalChatMessages ?? 0).toLocaleString(), sub: 'All time',                         icon: MessageSquare, cls: 'text-green-400' },
              { label: 'Total Revenue',   value: usd(data?.summary.totalRevenue ?? 0), sub: `${data?.summary.totalTips ?? 0} tips`,                icon: DollarSign,   cls: 'text-gold' },
            ].map(({ label, value, sub, icon: Icon, cls }) => (
              <div key={label} className="rounded-2xl border border-white/10 p-4" style={{ background: 'rgba(255,255,255,0.02)' }}>
                <div className="flex items-center gap-2 mb-2">
                  <Icon className={`w-4 h-4 ${cls}`} />
                  <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider">{label}</span>
                </div>
                <p className="text-2xl font-bold text-white">{value}</p>
                <p className="text-xs text-white/30 mt-1">{sub}</p>
              </div>
            ))
        }
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-xl bg-white/5 border border-white/10 mb-6 w-fit max-w-full overflow-x-auto no-scrollbar">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-4 min-h-[40px] whitespace-nowrap rounded-lg text-sm font-medium transition ${
              tab === id ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'
            }`}
          >
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {/* ── Overview tab ── */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Viewer trend chart */}
          <ChartCard title="Avg Viewers — Last 30 Days" icon={<Eye className="w-4 h-4 text-blue-400" />}>
            {!loading && data ? (
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={data.viewerTrend} margin={{ top: 5, right: 5, bottom: 5, left: 0 }}>
                  <defs>
                    <linearGradient id="viewGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="#3b82f6" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="date" tick={axTick} tickLine={false} axisLine={false} interval={4}
                    tickFormatter={(v: string) => v.slice(5)} />
                  <YAxis tick={axTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={{ color: 'rgba(255,255,255,0.5)' }} />
                  <Area type="monotone" dataKey="avgViewers" stroke="#3b82f6" fill="url(#viewGrad)" strokeWidth={2} name="Avg viewers" />
                </AreaChart>
              </ResponsiveContainer>
            ) : <Skeleton h={220} />}
          </ChartCard>

          {/* Top 5 streams mini-table */}
          {!loading && data && (
            <ChartCard title="Top Streams" icon={<Zap className="w-4 h-4 text-gold" />}>
              <TopStreamsMini streams={sortedStreams.slice(0, 5)} />
            </ChartCard>
          )}
        </div>
      )}

      {/* ── Streams tab ── */}
      {tab === 'streams' && (
        <div className="rounded-2xl border border-white/10 overflow-x-auto" style={{ background: 'rgba(255,255,255,0.02)' }}>
          {loading ? (
            <div className="p-6 space-y-3 animate-pulse">{[...Array(6)].map((_, i) => <div key={i} className="h-10 bg-white/5 rounded-xl" />)}</div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono text-white/30 uppercase tracking-wider border-b border-white/10">
                  <th className="px-5 py-3 text-left">Stream</th>
                  <th className="px-4 py-3 text-left">By</th>
                  <th className="px-4 py-3 text-left">Duration</th>
                  <SortTh label="Peak" sortKey="peakViewers" current={sortKey} asc={sortAsc} onSort={toggleSort} />
                  <SortTh label="Avg" sortKey="avgViewers" current={sortKey} asc={sortAsc} onSort={toggleSort} />
                  <SortTh label="Chat" sortKey="chatMessages" current={sortKey} asc={sortAsc} onSort={toggleSort} />
                  <SortTh label="Revenue" sortKey="revenue" current={sortKey} asc={sortAsc} onSort={toggleSort} />
                </tr>
              </thead>
              <tbody>
                {sortedStreams.length === 0 && (
                  <tr><td colSpan={7} className="px-5 py-10 text-center text-white/30 text-sm">No streams yet</td></tr>
                )}
                {sortedStreams.map((s) => (
                  <tr key={s.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02] transition">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        {s.isLive && <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse flex-shrink-0" />}
                        <span className="text-white font-medium truncate max-w-[180px]">{s.title}</span>
                        {s.category && <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-white/5 text-white/30 font-mono flex-shrink-0">{s.category}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-white/50 font-mono text-xs">{s.username}</td>
                    <td className="px-4 py-3 text-white/50 font-mono text-xs">{dur(s.startedAt, s.endedAt)}</td>
                    <td className="px-4 py-3 text-blue-300 font-mono text-xs text-right">{s.peakViewers}</td>
                    <td className="px-4 py-3 text-white/50 font-mono text-xs text-right">{s.avgViewers}</td>
                    <td className="px-4 py-3 text-green-400/80 font-mono text-xs text-right">{s.chatMessages.toLocaleString()}</td>
                    <td className="px-4 py-3 text-gold font-mono text-xs text-right">{s.revenue ? usd(s.revenue) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ── Audience tab ── */}
      {tab === 'audience' && (
        <div className="space-y-6">
          <ChartCard title="Viewer Distribution" icon={<Users className="w-4 h-4 text-purple-400" />}>
            {loading || !data ? <Skeleton h={220} /> : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={data.viewerTrend} margin={{ top: 5, right: 5, bottom: 5, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="date" tick={axTick} tickLine={false} axisLine={false} interval={4}
                    tickFormatter={(v: string) => v.slice(5)} />
                  <YAxis tick={axTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={{ color: 'rgba(255,255,255,0.5)' }} />
                  <Bar dataKey="avgViewers" fill="#7c3aed" radius={[3, 3, 0, 0]} name="Avg viewers" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          {!loading && data && (
            <ChartCard title="Engagement by Stream" icon={<TrendingUp className="w-4 h-4 text-green-400" />}>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={sortedStreams.slice(0, 10).map((s) => ({
                    name: s.title.length > 16 ? s.title.slice(0, 16) + '…' : s.title,
                    chat: s.chatMessages,
                    viewers: s.peakViewers,
                  }))}
                  margin={{ top: 5, right: 5, bottom: 20, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="name" tick={{ fill: 'rgba(255,255,255,0.3)', fontSize: 9, fontFamily: 'IBM Plex Mono' }}
                    tickLine={false} axisLine={false} angle={-20} textAnchor="end" />
                  <YAxis tick={axTick} tickLine={false} axisLine={false} yAxisId="left" />
                  <YAxis tick={axTick} tickLine={false} axisLine={false} yAxisId="right" orientation="right" />
                  <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={{ color: 'rgba(255,255,255,0.5)' }} />
                  <Bar dataKey="viewers" fill="#3b82f6" radius={[3, 3, 0, 0]} name="Peak viewers" yAxisId="left" />
                  <Bar dataKey="chat" fill="#22c55e" radius={[3, 3, 0, 0]} name="Chat msgs" yAxisId="right" />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          )}
        </div>
      )}

      {/* ── Team tab ── */}
      {tab === 'team' && (
        <div className="rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
          <div className="flex items-center gap-2 px-5 py-3 border-b border-white/10">
            <Award className="w-4 h-4 text-gold" />
            <span className="text-sm font-semibold text-white">Member Contribution</span>
          </div>
          {loading ? (
            <div className="p-6 space-y-3 animate-pulse">{[...Array(4)].map((_, i) => <div key={i} className="h-12 bg-white/5 rounded-xl" />)}</div>
          ) : !data || data.memberActivity.length === 0 ? (
            <p className="px-5 py-10 text-center text-white/30 text-sm">No member data yet</p>
          ) : (
            <div>
              {data.memberActivity.map((m, i) => {
                const maxStreams = data.memberActivity[0]?.streamCount || 1;
                const pct = Math.max(4, (m.streamCount / maxStreams) * 100);
                return (
                  <div key={m.userId ?? m.username} className="flex items-center gap-4 px-5 py-3.5 border-b border-white/5 last:border-0">
                    <span className="text-xs font-mono text-white/30 w-5">{i + 1}</span>
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-burgundy to-gold/60 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                      {m.username[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-semibold text-white">{m.username}</span>
                        <span className="text-[10px] font-mono text-white/30 uppercase">{m.role}</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-burgundy to-gold/60 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-white/70 w-20 text-right font-mono">
                      {m.streamCount} stream{m.streamCount !== 1 ? 's' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const axTick = {
  fill: 'rgba(255,255,255,0.3)',
  fontSize: 10,
  fontFamily: 'IBM Plex Mono',
};

function ChartCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 p-5" style={{ background: 'rgba(255,255,255,0.02)' }}>
      <div className="flex items-center gap-2 mb-4">
        {icon}
        <span className="text-sm font-semibold text-white">{title}</span>
      </div>
      {children}
    </div>
  );
}

function Skeleton({ h }: { h: number }) {
  return <div className="animate-pulse rounded-xl bg-white/5" style={{ height: h }} />;
}

function TopStreamsMini({ streams }: { streams: WorkspaceAnalyticsData['topStreams'] }) {
  if (streams.length === 0) return <p className="py-4 text-center text-white/30 text-sm">No streams yet</p>;
  return (
    <div>
      {streams.map((s, i) => (
        <div key={s.id} className="flex items-center gap-3 py-2.5 border-b border-white/5 last:border-0">
          <span className="text-xs font-mono text-white/30 w-4">{i + 1}</span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">{s.title}</p>
            <p className="text-[10px] font-mono text-white/30">{s.username}</p>
          </div>
          <div className="flex gap-4 text-xs font-mono flex-shrink-0">
            <span className="text-blue-300" title="Peak viewers"><Eye className="w-3 h-3 inline mr-0.5" />{s.peakViewers}</span>
            <span className="text-green-400/80" title="Chat"><MessageSquare className="w-3 h-3 inline mr-0.5" />{s.chatMessages}</span>
            {s.revenue > 0 && <span className="text-gold" title="Revenue">{usd(s.revenue)}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function SortTh({ label, sortKey: k, current, asc, onSort }: {
  label: string; sortKey: SortKey; current: SortKey; asc: boolean; onSort: (k: SortKey) => void;
}) {
  const active = current === k;
  return (
    <th
      className={`px-4 py-3 text-right cursor-pointer select-none hover:text-white/60 transition ${active ? 'text-white/70' : ''}`}
      onClick={() => onSort(k)}
    >
      {label}
      {active ? (asc ? <ChevronUp className="w-3 h-3 inline ml-1" /> : <ChevronDown className="w-3 h-3 inline ml-1" />) : null}
    </th>
  );
}
