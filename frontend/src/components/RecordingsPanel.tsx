import { useState, useEffect } from 'react';
import { Download, RefreshCw, Disc } from 'lucide-react';

interface Chunk {
  chunkIndex: number;
  durationMs: number;
  sizeBytes: number;
  url: string;
}

interface GuestGroup {
  guestUserId: string;
  guestName: string;
  sessionId: string;
  chunks: Chunk[];
}

interface Props {
  streamId: string;
}

function fmt(ms: number): string {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function fmtBytes(b: number): string {
  if (b > 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024).toFixed(0)} KB`;
}

export default function RecordingsPanel({ streamId }: Props) {
  const [groups, setGroups] = useState<GuestGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const token = localStorage.getItem('token');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/recordings/${streamId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to load recordings');
      const data = await res.json();
      setGroups(data.recordings ?? []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error loading recordings');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (streamId) load(); }, [streamId]);

  if (!streamId) return null;

  return (
    <div className="bg-obsidian/60 rounded-xl p-4 border border-white/10 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Disc className="w-3.5 h-3.5 text-burgundy" />
          <h3 className="text-white font-semibold text-sm">Recordings</h3>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="text-white/40 hover:text-white p-1 rounded transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <p className="text-red-400 text-xs bg-red-900/20 border border-red-800/40 rounded-lg px-3 py-2">{error}</p>
      )}

      {!loading && groups.length === 0 && (
        <p className="text-white/30 text-xs text-center py-3">
          No recordings yet. Start a guest recording to see chunks here.
        </p>
      )}

      {groups.map(g => (
        <div key={g.guestUserId} className="bg-white/5 rounded-lg p-3 border border-white/10 space-y-2">
          <p className="text-white text-xs font-semibold">{g.guestName || g.guestUserId}</p>
          <div className="space-y-1">
            {g.chunks.map(c => (
              <div key={c.chunkIndex} className="flex items-center justify-between text-xs">
                <span className="text-white/50 font-mono">
                  Chunk {c.chunkIndex + 1} · {fmt(c.durationMs)} · {fmtBytes(c.sizeBytes)}
                </span>
                {c.url ? (
                  <a
                    href={c.url}
                    download
                    className="flex items-center gap-1 text-gold/80 hover:text-gold transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Download
                  </a>
                ) : (
                  <span className="text-white/20">S3 not configured</span>
                )}
              </div>
            ))}
          </div>
          <p className="text-white/25 text-xs font-mono">
            Total: {fmt(g.chunks.reduce((a, c) => a + c.durationMs, 0))} ·{' '}
            {fmtBytes(g.chunks.reduce((a, c) => a + c.sizeBytes, 0))}
          </p>
        </div>
      ))}
    </div>
  );
}
