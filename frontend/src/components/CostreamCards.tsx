import { useEffect, useState, useCallback } from 'react';
import { ExternalLink, Radio } from 'lucide-react';
import api from '@/utils/api';
import { fmtReach } from '@/hooks/useCrew';

interface Card { userId: string; username: string; avatar: string | null; channels: { platform: string; channelUrl: string | null }[]; followers: number }

// Viewer room: one card per guest who is broadcasting this show to their own channel(s).
export default function CostreamCards({ streamId, wsLastMsg }: { streamId: string; wsLastMsg?: any }) {
  const [cards, setCards] = useState<Card[]>([]);
  const load = useCallback(async () => {
    try { setCards((await api.get(`/stage/${streamId}/costreams`)).data.costreams || []); } catch { /* silent */ }
  }, [streamId]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const t = wsLastMsg?.type;
    if (t === 'guest_spotlight' || t === 'stage_order' || t === 'guest_relay_status' || t === 'stage_removed') load();
  }, [wsLastMsg, load]);
  if (!cards.length) return null;
  return (
    <section className="card space-y-3" aria-label="Guest channels">
      <h3 className="font-mono text-xs text-white/50 uppercase tracking-widest flex items-center gap-2"><Radio className="w-4 h-4 text-gold" /> Also streaming on guest channels</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {cards.map((c) => (
          <div key={c.userId} className="flex items-center gap-3 rounded-xl bg-white/5 border border-white/10 p-2.5">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-white/10 flex items-center justify-center flex-shrink-0">
              {c.avatar ? <img src={c.avatar} alt="" className="w-full h-full object-cover" /> : <span className="text-white/60">{c.username[0]?.toUpperCase()}</span>}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm text-white truncate">{c.username}</p>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {c.channels.map((ch, i) => ch.channelUrl ? (
                  <a key={i} href={ch.channelUrl} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-gold/10 border border-gold/30 text-gold min-h-[24px]">
                    {ch.platform}<ExternalLink className="w-2.5 h-2.5" />
                  </a>
                ) : (
                  <span key={i} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 text-white/50">{ch.platform}</span>
                ))}
                {c.followers > 0 && <span className="text-[10px] font-mono text-white/40 self-center">{fmtReach(c.followers)} followers</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
