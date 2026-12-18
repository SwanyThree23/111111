import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Send } from 'lucide-react';
import api from '@/utils/api';

type Segment = 'superfan' | 'regular' | 'at_risk' | 'new' | 'casual';
interface Fan { id: string; username: string; segment: Segment; tipCents: number; streamsAttended: number; messages: number; follows: boolean; lastSeen: string }
interface Data { windowDays: number; counts: Record<Segment, number>; fans: Fan[] }

const LABEL: Record<Segment, string> = { superfan: 'Superfans', regular: 'Regulars', at_risk: 'At risk', new: 'New', casual: 'Casual' };
const HINT: Record<Segment, string> = {
  superfan: '$20+ tipped, or 5+ streams and a tip',
  regular: '3+ streams watched',
  at_risk: '3+ streams, not seen in 30 days',
  new: 'first seen in the last 14 days',
  casual: 'everyone else',
};
const ORDER: Segment[] = ['superfan', 'regular', 'at_risk', 'new', 'casual'];
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

// Who your audience is, grouped by how they behave. Outreach is an in-app message to followers only.
export default function FansPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [seg, setSeg] = useState<Segment>('superfan');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { api.get('/fans').then((r) => setData(r.data)).catch(() => setData(null)); }, []);
  useEffect(load, [load]);
  if (!data) return null;

  const list = data.fans.filter((f) => f.segment === seg);
  const reachable = list.filter((f) => f.follows).length;
  const canMessage = seg !== 'casual';

  const send = async () => {
    if (!msg.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.post('/fans/notify', { segment: seg, message: msg.trim() });
      toast.success(`Sent to ${r.data.sent} ${r.data.sent === 1 ? 'fan' : 'fans'}`);
      setMsg('');
    } catch (e) {
      toast.error((e as { response?: { data?: { error?: string } } }).response?.data?.error || 'Could not send');
    } finally { setBusy(false); }
  };

  return (
    <section className="card space-y-4" aria-label="Fans">
      <div>
        <h2 className="font-display text-xl tracking-wider text-white">FANS</h2>
        <p className="text-xs font-mono text-white/40 mt-1">
          Signed-in viewers and tippers from the last {data.windowDays} days. Anonymous viewers aren't included.
        </p>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" data-no-swipe>
        {ORDER.map((s) => (
          <button key={s} onClick={() => setSeg(s)} aria-pressed={seg === s}
                  className={`shrink-0 min-h-[44px] px-4 rounded-full border text-xs font-mono ${seg === s ? 'bg-gold/20 border-gold/40 text-gold' : 'bg-white/5 border-white/10 text-white/50'}`}>
            {LABEL[s]} <span className="opacity-60">{data.counts[s]}</span>
          </button>
        ))}
      </div>
      <p className="text-[10px] font-mono text-white/30 -mt-2">{LABEL[seg]}: {HINT[seg]}</p>

      {list.length === 0 ? (
        <p className="text-sm font-mono text-white/40">No one in this group yet.</p>
      ) : (
        <ul className="divide-y divide-white/5">
          {list.slice(0, 25).map((f) => (
            <li key={f.id} className="flex items-center gap-3 py-2 text-sm font-mono">
              <span className="flex-1 min-w-0 truncate text-white/80">@{f.username}{f.follows && <span className="ml-2 text-[10px] text-gold/70">follows</span>}</span>
              <span className="text-white/40 text-xs shrink-0">{f.streamsAttended} {f.streamsAttended === 1 ? 'stream' : 'streams'}</span>
              <span className="text-gold text-xs shrink-0 w-16 text-right">{f.tipCents ? usd(f.tipCents) : '—'}</span>
            </li>
          ))}
        </ul>
      )}

      {canMessage && (
        <div className="space-y-2 pt-1">
          <p className="text-[10px] font-mono text-white/40 uppercase">Message this group · followers only ({reachable} reachable) · once per 24h</p>
          <div className="flex gap-2">
            <input value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={140} placeholder="e.g. Going live Friday 8pm, come hang out"
                   aria-label="Message to this fan group"
                   className="flex-1 min-w-0 min-h-[44px] bg-obsidian border border-white/10 rounded-xl px-3 text-base text-white placeholder-white/30 outline-none focus:border-gold/40" />
            <button onClick={send} disabled={!msg.trim() || busy || reachable === 0} aria-label="Send"
                    className="min-h-[44px] w-12 rounded-xl bg-burgundy text-white flex items-center justify-center disabled:opacity-40">
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
