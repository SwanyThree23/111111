import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Radio, Plus, ExternalLink, Eye, MessageSquare, Video,
  Globe, Lock, Filter, Search,
} from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { RoleGate } from '@/components/RoleGate';
import { Stream } from '@/types';
import api from '@/utils/api';
import toast from 'react-hot-toast';

const STATUS_BADGE: Record<string, string> = {
  LIVE:     'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-900/40 text-red-300 border border-red-500/30',
  STARTING: 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-yellow-900/30 text-yellow-300 border border-yellow-500/20',
  STOPPING: 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-yellow-900/30 text-yellow-300 border border-yellow-500/20',
  STOPPED:  'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 text-white/40 border border-white/10',
  IDLE:     'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 text-white/30 border border-white/10',
  ERROR:    'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-900/20 text-red-400/80 border border-red-500/20',
};

type ViewFilter = 'all' | 'live' | 'mine';

export default function WorkspaceContent() {
  const { workspace, can } = useWorkspace();
  const navigate = useNavigate();
  const [streams, setStreams] = useState<Stream[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<ViewFilter>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!workspace) return;
    setLoading(true);
    api.get(`/workspaces/${workspace.slug}/streams`)
      .then((r) => setStreams(r.data || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [workspace?.slug]);

  const deleteStream = async (id: string, title: string) => {
    if (!can('stream.delete')) { toast.error('You don\'t have permission to delete streams'); return; }
    if (!confirm(`Delete "${title}"?`)) return;
    try {
      await api.delete(`/streams/${id}`);
      toast.success('Stream deleted');
      setStreams((prev) => prev.filter((s) => s.id !== id));
    } catch { toast.error('Delete failed'); }
  };

  const filtered = streams.filter((s) => {
    if (view === 'live' && !s.isLive) return false;
    if (query && !s.title.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const liveCount = streams.filter((s) => s.isLive).length;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Video className="w-6 h-6 text-white/60" /> Content & VODs
          </h1>
          <p className="text-white/40 text-sm mt-1">
            {streams.length} stream{streams.length !== 1 ? 's' : ''}
            {liveCount > 0 && <> · <span className="text-red-400 font-semibold">{liveCount} live now</span></>}
          </p>
        </div>
        <RoleGate action="stream.create">
          <button
            onClick={() => navigate('/go-live')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-dark
                       text-white font-semibold text-sm transition"
          >
            <Radio className="w-4 h-4" /> Go Live
          </button>
        </RoleGate>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="flex gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
          {(['all', 'live'] as ViewFilter[]).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition capitalize ${
                view === v ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'
              }`}
            >
              {v === 'live' ? (
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" /> Live
                </span>
              ) : v}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-0 max-w-xs relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/30" />
          <input
            type="text"
            placeholder="Search streams…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm
                       text-white placeholder-white/30 focus:outline-none focus:border-white/20"
          />
        </div>
      </div>

      {/* Stream grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 animate-pulse">
          {[...Array(6)].map((_, i) => <div key={i} className="h-44 rounded-2xl bg-white/5" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 py-20 text-center" style={{ background: 'rgba(255,255,255,0.02)' }}>
          <Radio className="w-10 h-10 mx-auto mb-3 text-white/10" />
          <p className="text-white/40 font-semibold">
            {query ? 'No streams match your search' : view === 'live' ? 'No streams are live right now' : 'No streams yet in this workspace'}
          </p>
          {view === 'all' && !query && (
            <RoleGate action="stream.create">
              <button
                onClick={() => navigate('/go-live')}
                className="mt-4 flex items-center gap-2 mx-auto px-4 py-2 rounded-xl bg-burgundy hover:bg-burgundy-dark text-white text-sm font-semibold transition"
              >
                <Plus className="w-4 h-4" /> Go Live Now
              </button>
            </RoleGate>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((stream) => (
            <StreamCard
              key={stream.id}
              stream={stream}
              canDelete={can('stream.delete')}
              onDelete={() => deleteStream(stream.id, stream.title)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function StreamCard({ stream, canDelete, onDelete }: {
  stream: Stream;
  canDelete: boolean;
  onDelete: () => void;
}) {
  return (
    <div className="rounded-2xl border border-white/10 overflow-hidden hover:border-white/20 transition group"
      style={{ background: 'rgba(255,255,255,0.02)' }}>
      {/* Thumbnail / Live indicator */}
      <div className="relative h-32 bg-gradient-to-br from-obsidian-50 to-burgundy/10 overflow-hidden">
        {stream.thumbnailUrl ? (
          <img src={stream.thumbnailUrl} alt={stream.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Radio className="w-10 h-10 text-white/10" />
          </div>
        )}
        {stream.isLive && (
          <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-1 rounded-full bg-red-900/80 border border-red-500/40">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
            <span className="text-[10px] font-bold text-red-200">LIVE</span>
          </div>
        )}
        {stream.category && (
          <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/60 text-[9px] font-mono text-white/60">
            {stream.category}
          </div>
        )}
        {/* Overlay actions */}
        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-3">
          <Link
            to={`/streams/${stream.id}`}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition text-white"
            title="View stream"
          >
            <ExternalLink className="w-4 h-4" />
          </Link>
          {canDelete && (
            <button
              onClick={onDelete}
              className="p-2 rounded-xl bg-red-900/40 hover:bg-red-900/60 transition text-red-300"
              title="Delete stream"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="p-4">
        <div className="flex items-start justify-between gap-2 mb-2">
          <h3 className="text-sm font-semibold text-white leading-tight truncate">{stream.title}</h3>
          <span className={STATUS_BADGE[stream.status] || STATUS_BADGE.IDLE}>
            {stream.status}
          </span>
        </div>

        {stream.user && (
          <p className="text-xs text-white/40 font-mono mb-2">by {stream.user.username}</p>
        )}

        <div className="flex items-center gap-4 text-xs font-mono text-white/30">
          <span className="flex items-center gap-1">
            {stream.isPublic ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            {stream.isPublic ? 'Public' : 'Private'}
          </span>
          {stream.currentViewers != null && stream.currentViewers > 0 && (
            <span className="flex items-center gap-1 text-blue-400/70">
              <Eye className="w-3 h-3" /> {stream.currentViewers}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
