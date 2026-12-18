import { useEffect, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '@/utils/api';

interface StreamRow { id: string; title: string; startedAt: string; peakViewers: number; curve: number[] | null; endRetention: number | null }
interface Retention {
  windowDays: number;
  streams: StreamRow[];
  viewers: { unique: number; repeatRate: number | null; nextStreamReturnRate: number | null; avgWatchSeconds: number | null; avgWatchShare: number | null };
  chatters: { unique: number; repeatRate: number | null; nextStreamReturnRate: number | null };
  tippers: { unique: number; repeatRate: number | null; avgLifetimeCents: number | null; top: { username: string; total: number; tips: number }[] };
}

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const mins = (s: number | null) => (s === null ? '—' : s < 90 ? `${s}s` : `${Math.round(s / 60)} min`);
const usd = (c: number | null) => (c === null ? '—' : `$${(c / 100).toFixed(2)}`);

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
      <p className="text-[10px] font-mono text-white/40 uppercase">{label}</p>
      <p className="font-display text-2xl text-white mt-1">{value}</p>
      {hint && <p className="text-[10px] font-mono text-white/30 mt-1">{hint}</p>}
    </div>
  );
}

// Audience holding + who comes back. Based on concurrent-viewer samples and signed-in chatters/tippers.
export default function RetentionPanel() {
  const [data, setData] = useState<Retention | null>(null);
  const [sel, setSel] = useState('');

  useEffect(() => {
    api.get('/analytics/retention').then((r) => {
      setData(r.data);
      const withCurve = [...(r.data.streams as StreamRow[])].reverse().find((s) => s.curve);
      if (withCurve) setSel(withCurve.id);
    }).catch(() => setData(null));
  }, []);

  if (!data) return null;
  const withCurve = data.streams.filter((s) => s.curve);
  const cur = withCurve.find((s) => s.id === sel) ?? null;
  const chart = cur?.curve?.map((v, i) => ({ at: `${i * 10}%`, held: Math.round(v * 100) })) ?? [];
  const empty = data.streams.length === 0;

  return (
    <section className="card space-y-4" aria-label="Retention">
      <div>
        <h2 className="font-display text-xl tracking-wider text-white">RETENTION</h2>
        <p className="text-xs font-mono text-white/40 mt-1">
          Last {data.windowDays} days. Per-person numbers cover signed-in viewers only (watched 30s or more); anonymous viewers aren't tracked individually.
        </p>
      </div>

      {empty ? (
        <p className="text-sm font-mono text-white/40">Finish a stream to see how well you hold your audience.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Stat label="Viewers back for a 2nd stream" value={pct(data.viewers.repeatRate)} hint={`${data.viewers.unique} signed-in viewers`} />
            <Stat label="Viewers back for the next stream" value={pct(data.viewers.nextStreamReturnRate)} />
            <Stat label="Avg watch time" value={mins(data.viewers.avgWatchSeconds)} hint={data.viewers.avgWatchShare === null ? undefined : `${pct(data.viewers.avgWatchShare)} of the show`} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Stat label="Chatters back for a 2nd stream" value={pct(data.chatters.repeatRate)} hint={`${data.chatters.unique} unique`} />
            <Stat label="Back for the very next stream" value={pct(data.chatters.nextStreamReturnRate)} />
            <Stat label="Repeat tippers" value={pct(data.tippers.repeatRate)} hint={`${data.tippers.unique} tippers`} />
            <Stat label="Avg lifetime per tipper" value={usd(data.tippers.avgLifetimeCents)} hint="gross, before fees" />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-[10px] font-mono text-white/40 uppercase">Audience held, % of peak across the broadcast</p>
              {withCurve.length > 0 && (
                <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Stream"
                        className="max-w-[55%] bg-obsidian border border-white/10 rounded-lg px-2 py-2 text-base sm:text-xs font-mono text-white/70">
                  {withCurve.map((s) => <option key={s.id} value={s.id}>{s.title} · peak {s.peakViewers}</option>)}
                </select>
              )}
            </div>
            {cur ? (
              <>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chart} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis dataKey="at" tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 10 }} />
                      <YAxis domain={[0, 100]} tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 10 }} unit="%" />
                      <Tooltip formatter={(v: number) => [`${v}% of peak`, 'Watching']} contentStyle={{ background: '#12121C', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }} />
                      <Area dataKey="held" stroke="#C9A24B" fill="rgba(201,162,75,0.2)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs font-mono text-white/50 mt-1">
                  {pct(cur.endRetention)} of peak was still watching at the end. Biggest drop: {biggestDrop(cur.curve!)}.
                </p>
              </>
            ) : (
              <p className="text-xs font-mono text-white/30">Not enough viewer samples yet (needs a few minutes of live data per stream).</p>
            )}
          </div>

          {data.tippers.top.length > 0 && (
            <div>
              <p className="text-[10px] font-mono text-white/40 uppercase mb-2">Top supporters</p>
              <ul className="space-y-1">
                {data.tippers.top.map((t) => (
                  <li key={t.username} className="flex justify-between text-sm font-mono text-white/70">
                    <span className="truncate">@{t.username}</span>
                    <span className="text-gold shrink-0 ml-2">{usd(t.total)} · {t.tips} {t.tips === 1 ? 'tip' : 'tips'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function biggestDrop(curve: number[]): string {
  let worst = 0, at = -1;
  for (let i = 1; i < curve.length; i++) {
    const d = curve[i - 1] - curve[i];
    if (d > worst) { worst = d; at = i; }
  }
  return at < 0 || worst < 0.05 ? 'none, steady throughout' : `${at * 10}% into the show (−${Math.round(worst * 100)} pts)`;
}
