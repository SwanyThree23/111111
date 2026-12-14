import { useEffect, useState } from 'react';

export function fmtStartsIn(ms: number): string {
  if (ms <= 0) return 'now';
  const m = Math.round(ms / 60000);
  if (m < 60) return `in ${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `in ${h}h ${m % 60}m`;
  return `in ${Math.floor(h / 24)}d ${h % 24}h`;
}

// "Starting in" chip; pulses during the final hour.
export default function StartingInChip({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const ms = new Date(at).getTime() - now;
  const soon = ms <= 3_600_000;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border whitespace-nowrap ${soon ? 'bg-gold/15 border-gold/50 text-gold animate-pulse' : 'bg-white/5 border-white/10 text-white/50'}`}>
      <span className="w-1 h-1 rounded-full bg-current" />Starting {fmtStartsIn(ms)}
    </span>
  );
}
