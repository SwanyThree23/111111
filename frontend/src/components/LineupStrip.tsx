import { useEffect, useState, useCallback } from 'react';
import api from '@/utils/api';

interface Item { userId: string; username: string; avatar: string | null; isHost: boolean }

// Viewer room: the on-stage order the crew chose. The host tile is first when the host pinned it.
export default function LineupStrip({ streamId, wsLastMsg }: { streamId: string; wsLastMsg?: any }) {
  const [lineup, setLineup] = useState<Item[]>([]);
  const load = useCallback(async () => { try { setLineup((await api.get(`/stage/${streamId}/lineup`)).data.lineup || []); } catch { /* silent */ } }, [streamId]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = wsLastMsg?.type; if (t === 'stage_order' || t === 'guest_spotlight' || t === 'stage_removed') load(); }, [wsLastMsg, load]);
  if (lineup.length < 2) return null;
  return (
    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar" data-no-swipe aria-label="Stage order">
      <span className="text-[10px] font-mono text-white/35 uppercase tracking-widest flex-shrink-0">On stage</span>
      {lineup.map((m, i) => (
        <div key={m.userId} className="flex items-center gap-1.5 flex-shrink-0 rounded-full bg-white/5 border border-white/10 pl-1 pr-2.5 py-1" title={m.isHost ? 'Host' : 'Guest'}>
          <span className="text-[9px] font-mono text-gold w-3 text-center">{i + 1}</span>
          <span className={`w-6 h-6 rounded-full overflow-hidden bg-white/10 flex items-center justify-center text-[10px] ${m.isHost ? 'ring-1 ring-gold' : ''}`}>
            {m.avatar ? <img src={m.avatar} alt="" className="w-full h-full object-cover" /> : m.username[0]?.toUpperCase()}
          </span>
          <span className="text-[11px] text-white/80 max-w-[90px] truncate">{m.username}</span>
        </div>
      ))}
    </div>
  );
}
