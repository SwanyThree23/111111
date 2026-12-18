import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MessageSquare, Pin, PinOff, Trash2, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';
import { useAuth } from '@/utils/auth';

interface Comment { id: string; username: string; body: string; offsetSeconds: number | null; pinned: boolean; createdAt: string; mine: boolean }
interface Thread { open: boolean; durationSeconds: number | null; canModerate: boolean; comments: Comment[] }

const fmt = (s: number) => `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;

// "1:23" or "1:02:03" -> seconds; empty -> undefined; invalid -> null
function parseTime(v: string): number | undefined | null {
  const t = v.trim();
  if (!t) return undefined;
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(t)) return null;
  return t.split(':').map(Number).reduce((a, n) => a * 60 + n, 0);
}

// Post-stream thread for an ended room. Comments can point at a moment ("at 12:40").
export default function DiscussionPanel({ streamId }: { streamId: string }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [thread, setThread] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [at, setAt] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.get(`/discussion/${streamId}`).then((r) => setThread(r.data)).catch(() => setThread(null));
  }, [streamId]);
  useEffect(load, [load]);

  if (!thread) return null;

  const post = async () => {
    const offset = parseTime(at);
    if (offset === null) { toast.error('Time looks like 12:40 or 1:02:03'); return; }
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await api.post(`/discussion/${streamId}`, { body: text.trim(), ...(offset !== undefined ? { offsetSeconds: offset } : {}) });
      setText(''); setAt(''); load();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } }).response?.data?.error;
      toast.error(msg || 'Could not post');
    } finally { setBusy(false); }
  };
  const act = (fn: Promise<unknown>) => fn.then(load).catch(() => toast.error('Action failed'));

  return (
    <section className="p-4 flex-shrink-0 border-b border-white/10" aria-label="Discussion">
      <h2 className="font-display text-sm tracking-wider text-white flex items-center gap-2 mb-3">
        <MessageSquare className="w-4 h-4 text-gold" /> DISCUSSION
        <span className="text-[10px] font-mono text-white/30 font-normal">{thread.comments.length}</span>
      </h2>

      <div className="space-y-2 max-h-[45vh] overflow-y-auto mb-3">
        {thread.comments.length === 0 && (
          <p className="text-xs font-mono text-white/30">{thread.open ? 'Be the first to weigh in on this stream.' : 'Opens when the stream ends.'}</p>
        )}
        {thread.comments.map((c) => (
          <div key={c.id} className={`rounded-xl p-2.5 border ${c.pinned ? 'border-gold/40 bg-gold/5' : 'border-white/10 bg-white/5'}`}>
            <div className="flex items-center gap-2 text-[10px] font-mono text-white/40">
              <span className="text-white/70">@{c.username}</span>
              {c.offsetSeconds !== null && (
                <span className="inline-flex items-center gap-0.5 text-gold"><Clock className="w-3 h-3" />{fmt(c.offsetSeconds)}</span>
              )}
              {c.pinned && <Pin className="w-3 h-3 text-gold" />}
              <span className="ml-auto flex items-center">
                {thread.canModerate && (
                  <button aria-label={c.pinned ? 'Unpin' : 'Pin'} className="w-8 h-8 flex items-center justify-center hover:text-white"
                          onClick={() => act(api.put(`/discussion/${streamId}/${c.id}/pin`, { pinned: !c.pinned }))}>
                    {c.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                  </button>
                )}
                {(c.mine || thread.canModerate) && (
                  <button aria-label="Delete" className="w-8 h-8 flex items-center justify-center hover:text-red-400"
                          onClick={() => act(api.delete(`/discussion/${streamId}/${c.id}`))}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            </div>
            <p className="text-sm text-white/80 mt-1 break-words whitespace-pre-wrap">{c.body}</p>
          </div>
        ))}
      </div>

      {!thread.open ? null : !user ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-mono text-white/40">Sign in to join the discussion</span>
          <Link to="/login" state={{ from: pathname }} className="min-h-[44px] px-4 inline-flex items-center rounded-xl bg-burgundy text-white text-xs font-mono">Sign in</Link>
        </div>
      ) : (
        <div className="space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2} placeholder="Add to the discussion…"
                    className="w-full bg-white/10 border border-white/10 rounded-xl px-3 py-2 text-base text-white placeholder-white/30 outline-none focus:border-gold/40 resize-none" />
          <div className="flex gap-2">
            <input value={at} onChange={(e) => setAt(e.target.value)} placeholder={`At ${thread.durationSeconds ? fmt(Math.min(754, thread.durationSeconds)) : '12:40'} (optional)`}
                   inputMode="numeric" aria-label="Moment in the stream"
                   className="w-0 flex-1 min-w-0 min-h-[44px] bg-white/10 border border-white/10 rounded-xl px-3 text-base font-mono text-white placeholder-white/30 outline-none focus:border-gold/40" />
            <button onClick={post} disabled={!text.trim() || busy} className="min-h-[44px] px-5 rounded-xl bg-burgundy text-white text-sm font-mono disabled:opacity-40">Post</button>
          </div>
        </div>
      )}
    </section>
  );
}
