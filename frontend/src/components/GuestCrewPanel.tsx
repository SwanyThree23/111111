import { useRef, useState } from 'react';
import { GripVertical, ChevronUp, ChevronDown, MicOff, Mic, UserMinus, Radio, Pin, PinOff, Lock, Unlock } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';
import { useCrew, fmtReach, CrewMember } from '@/hooks/useCrew';

interface Props { streamId: string; wsSend: (m: object) => void; wsLastMsg?: any }

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-[10px] font-mono text-white/20">no data yet</span>;
  const max = Math.max(...values, 50), w = 72, h = 20;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - (v / max) * h}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-label="Latency history" className="flex-shrink-0">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
const lat = (v: number[]) => (v.length ? v[v.length - 1] : null);
const latColor = (ms: number | null) => ms === null ? 'text-white/30' : ms < 100 ? 'text-green-400' : ms < 250 ? 'text-amber-300' : 'text-red-400';

// Host guest panel: drag (or use arrows) to set stage order, mute, remove, connection latency history.
export default function GuestCrewPanel({ streamId, wsSend, wsLastMsg }: Props) {
  const { crew, totalReach, guestChannels, hostFirst, setCrew, reload } = useCrew(streamId, wsLastMsg);
  const [muted, setMuted] = useState<Record<string, boolean>>({});
  const dragId = useRef<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const persist = async (next: CrewMember[]) => {
    setCrew(next);
    try { await api.put(`/stage/${streamId}/order`, { ids: next.map((c) => c.requestId) }); }
    catch { toast.error('Could not save order'); reload(); }
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= crew.length || from === to) return;
    const next = [...crew]; const [m] = next.splice(from, 1); next.splice(to, 0, m); persist(next);
  };
  const toggleMute = (c: CrewMember) => {
    const next = !muted[c.userId];
    wsSend({ type: 'host_control', streamId, targetUserId: c.userId, action: next ? 'mute' : 'unmute' });
    setMuted((m) => ({ ...m, [c.userId]: next }));
  };
  const togglePin = async (c: CrewMember) => {
    try { await api.put(`/stage/${streamId}/pin`, { requestId: c.requestId, pinned: !c.pinned }); reload(); }
    catch { toast.error('Could not pin'); }
  };
  const toggleHostFirst = async () => {
    try { await api.put(`/streams/${streamId}/host-first`, { enabled: !(hostFirst ?? true) }); reload(); }
    catch { toast.error('Could not update'); }
  };
  const remove = async (c: CrewMember) => {
    try { await api.delete(`/stage/${c.requestId}`); toast(`${c.username} removed from stage`); reload(); }
    catch { toast.error('Could not remove guest'); }
  };

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-mono text-sm text-white/60 uppercase tracking-widest">Guests on stage</h3>
        {guestChannels > 0 && (
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-gold/10 border border-gold/30 text-gold">
            {guestChannels} ch · {fmtReach(totalReach)} reach
          </span>
        )}
      </div>
      {crew.length === 0 && <p className="text-[11px] font-mono text-white/25">No guests on stage. Bring someone up from the Queue tab.</p>}
      <div className="flex items-center gap-2 rounded-xl border border-gold/30 bg-gold/5 px-2.5 py-2">
        <span className="w-5 text-center text-[10px] font-mono text-gold">{(hostFirst ?? true) ? 1 : '—'}</span>
        <span className="flex-1 text-sm text-white/90">You (host tile)</span>
        <button onClick={toggleHostFirst} aria-pressed={hostFirst ?? true} aria-label={(hostFirst ?? true) ? 'Unlock host tile from first position' : 'Lock host tile first'}
          className={`min-h-[36px] px-2 flex items-center gap-1 rounded-lg border text-[10px] font-mono ${(hostFirst ?? true) ? 'bg-gold/15 border-gold/40 text-gold' : 'bg-white/5 border-white/10 text-white/50'}`}>
          {(hostFirst ?? true) ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />} {(hostFirst ?? true) ? 'Pinned first' : 'Pin first'}
        </button>
      </div>
      <ul className="space-y-1.5" role="list">
        {crew.map((c, i) => {
          const ms = lat(c.latency);
          return (
            <li key={c.requestId}
              draggable
              onDragStart={() => { dragId.current = c.requestId; }}
              onDragOver={(e) => { e.preventDefault(); setOverId(c.requestId); }}
              onDragLeave={() => setOverId((o) => (o === c.requestId ? null : o))}
              onDrop={() => {
                const from = crew.findIndex((x) => x.requestId === dragId.current);
                setOverId(null); dragId.current = null; move(from, i);
              }}
              onDragEnd={() => { setOverId(null); dragId.current = null; }}
              className={`rounded-xl border px-2 py-2 bg-white/5 transition ${overId === c.requestId ? 'border-gold/60' : 'border-white/10'}`}>
              <div className="flex items-center gap-2">
                <GripVertical className="w-4 h-4 text-white/25 cursor-grab flex-shrink-0 hidden sm:block" aria-hidden />
                <span className="w-5 text-center text-[10px] font-mono text-gold flex-shrink-0">{i + 1}</span>
                <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center overflow-hidden flex-shrink-0">
                  {c.avatar ? <img src={c.avatar} alt="" className="w-7 h-7 object-cover" /> : <span className="text-xs text-white/50">{c.username[0]?.toUpperCase()}</span>}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white/90 truncate">{c.username}</p>
                  {c.relayEnabled && <p className="text-[10px] font-mono text-gold flex items-center gap-1"><Radio className="w-2.5 h-2.5" />{c.platforms.join(' · ') || 'broadcasting'}{c.followers ? ` · ${fmtReach(c.followers)}` : ''}</p>}
                </div>
                <div className="flex flex-col -my-1 flex-shrink-0">
                  <button onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${c.username} up`} className="p-1 text-white/40 disabled:opacity-20"><ChevronUp className="w-4 h-4" /></button>
                  <button onClick={() => move(i, i + 1)} disabled={i === crew.length - 1} aria-label={`Move ${c.username} down`} className="p-1 text-white/40 disabled:opacity-20"><ChevronDown className="w-4 h-4" /></button>
                </div>
              </div>
              <div className="flex items-center gap-2 mt-1.5 pl-7">
                <span className={`flex items-center gap-1.5 text-[10px] font-mono ${latColor(ms)}`} title="Connection latency to the server (not media latency)">
                  <Sparkline values={c.latency} />{ms === null ? '—' : `${ms}ms`}
                </span>
                <div className="ml-auto flex gap-1.5">
                  <button onClick={() => togglePin(c)} aria-pressed={!!c.pinned} aria-label={c.pinned ? `Unpin ${c.username}` : `Pin ${c.username} to top`}
                    className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border ${c.pinned ? 'bg-gold/15 border-gold/40 text-gold' : 'bg-white/5 border-white/10 text-white/50'}`}>
                    {c.pinned ? <Pin className="w-4 h-4" /> : <PinOff className="w-4 h-4" />}
                  </button>
                  <button onClick={() => toggleMute(c)} aria-pressed={!!muted[c.userId]}
                    className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border ${muted[c.userId] ? 'bg-red-900/40 border-red-700/40 text-red-300' : 'bg-white/5 border-white/10 text-white/50'}`}
                    aria-label={muted[c.userId] ? `Unmute ${c.username}` : `Mute ${c.username}`}>
                    {muted[c.userId] ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button onClick={() => remove(c)} aria-label={`Remove ${c.username} from stage`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-red-900/30 border border-red-800/30 text-red-400">
                    <UserMinus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
