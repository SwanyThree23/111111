import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { BarChart3, Pin, PinOff, Plus, RotateCcw, Square, X } from 'lucide-react';
import api from '@/utils/api';
import { usePoll, pct, PollSnap } from '@/hooks/usePoll';

const err = (e: unknown) => (e as { response?: { data?: { error?: string } } }).response?.data?.error || 'Something went wrong';

function Split({ poll, winner }: { poll: PollSnap; winner?: boolean }) {
  return (
    <div className="space-y-1">
      {poll.options.map((o, i) => (
        <div key={i} className="relative h-7 rounded-lg border border-white/10 overflow-hidden">
          <span className={`absolute inset-y-0 left-0 ${winner && poll.winner === i ? 'bg-gold/40' : 'bg-white/10'}`} style={{ width: `${pct(poll.counts[i], poll.total)}%` }} />
          <span className="relative flex justify-between px-2 leading-7 text-xs text-white/80"><span className="truncate">{o}</span><span className="font-mono">{pct(poll.counts[i], poll.total)}%</span></span>
        </div>
      ))}
    </div>
  );
}

// Host/producer controls: start, close, pin the winner to the stage, re-run the last poll, browse past polls.
export default function PollHostPanel({ streamId, wsLastMsg }: { streamId: string; wsLastMsg?: object | null }) {
  const { poll, reload } = usePoll(streamId, wsLastMsg as never);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [history, setHistory] = useState<PollSnap[]>([]);
  const [busy, setBusy] = useState(false);

  const loadHistory = useCallback(() => { api.get(`/polls/${streamId}/history`).then((r) => setHistory(r.data.polls)).catch(() => setHistory([])); }, [streamId]);
  useEffect(loadHistory, [loadHistory, poll?.id, poll?.status, poll?.pinned]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); reload(); loadHistory(); } catch (e) { toast.error(err(e)); } finally { setBusy(false); }
  };

  const start = () => run(async () => {
    await api.post(`/polls/${streamId}`, { question, options: options.map((o) => o.trim()).filter(Boolean) });
    setQuestion(''); setOptions(['', '']);
  }, 'Poll is live');

  const open = poll?.status === 'OPEN' ? poll : null;
  const lastClosed = history.find((h) => h.status === 'CLOSED') ?? null;
  const canStart = question.trim().length >= 3 && options.filter((o) => o.trim()).length >= 2;

  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3" aria-label="Polls">
      <h3 className="font-display text-sm tracking-wider text-white flex items-center gap-2"><BarChart3 className="w-4 h-4 text-gold" /> POLLS</h3>

      {open ? (
        <div className="space-y-2">
          <p className="text-sm text-white">{open.question}</p>
          <Split poll={open} />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-white/40">{open.total} {open.total === 1 ? 'vote' : 'votes'} so far</span>
            <button onClick={() => run(() => api.post(`/polls/${streamId}/close`), 'Voting closed')} disabled={busy}
                    className="min-h-[44px] px-4 rounded-xl bg-burgundy text-white text-xs font-mono flex items-center gap-1.5"><Square className="w-3.5 h-3.5" /> Close poll</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={140} placeholder="Ask your audience…" aria-label="Poll question"
                 className="w-full min-h-[44px] bg-obsidian border border-white/10 rounded-xl px-3 text-base text-white placeholder-white/30 outline-none focus:border-gold/40" />
          {options.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input value={o} onChange={(e) => setOptions((p) => p.map((x, j) => (j === i ? e.target.value : x)))} maxLength={60} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`}
                     className="flex-1 min-w-0 min-h-[44px] bg-obsidian border border-white/10 rounded-xl px-3 text-base text-white placeholder-white/30 outline-none focus:border-gold/40" />
              {options.length > 2 && <button aria-label="Remove option" onClick={() => setOptions((p) => p.filter((_, j) => j !== i))} className="w-11 h-11 flex items-center justify-center text-white/40"><X className="w-4 h-4" /></button>}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {options.length < 6 && <button onClick={() => setOptions((p) => [...p, ''])} className="min-h-[44px] px-3 rounded-xl border border-white/10 text-xs font-mono text-white/60 flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Option</button>}
            <button onClick={start} disabled={!canStart || busy} className="min-h-[44px] px-5 rounded-xl bg-burgundy text-white text-sm font-mono disabled:opacity-40">Start poll</button>
            {lastClosed && (
              <button onClick={() => run(() => api.post(`/polls/${streamId}/rerun`), 'Poll re-run')} disabled={busy} title={lastClosed.question}
                      className="min-h-[44px] px-3 rounded-xl border border-gold/40 text-gold text-xs font-mono flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" /> Re-run last poll</button>
            )}
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div>
          <p className="text-[10px] font-mono text-white/40 uppercase mb-2">Past polls</p>
          <div className="flex gap-2 overflow-x-auto pb-1" data-no-swipe>
            {history.filter((h) => h.status === 'CLOSED').map((h) => (
              <div key={h.id} className={`shrink-0 w-56 rounded-xl border p-2.5 space-y-1.5 ${h.pinned ? 'border-gold/50 bg-gold/5' : 'border-white/10 bg-obsidian'}`}>
                <p className="text-xs text-white/80 line-clamp-2">{h.question}</p>
                <Split poll={h} winner />
                <button onClick={() => run(() => api.put(`/polls/${streamId}/${h.id}/pin`, { pinned: !h.pinned }), h.pinned ? 'Removed from stage' : 'Pinned to stage')} disabled={busy}
                        className="w-full min-h-[44px] rounded-lg border border-white/10 text-[11px] font-mono text-white/70 flex items-center justify-center gap-1.5">
                  {h.pinned ? <><PinOff className="w-3.5 h-3.5" /> Remove from stage</> : <><Pin className="w-3.5 h-3.5" /> Pin result to stage</>}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
