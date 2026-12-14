import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { fmtReach } from '@/hooks/useCrew';

interface Spot { userId: string; name: string; avatar: string | null; channels: { platform: string }[]; followers: number }

// Brief spotlight over the viewer stage when a guest is brought on (and again when they start broadcasting).
export default function GuestSpotlight({ wsLastMsg }: { wsLastMsg?: any }) {
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    if (wsLastMsg?.type !== 'guest_spotlight' || !wsLastMsg.data) return;
    setSpot(wsLastMsg.data as Spot);
    const t = setTimeout(() => setSpot(null), 6500);
    return () => clearTimeout(t);
  }, [wsLastMsg]);
  if (!spot) return null;
  const channels = [...new Set(spot.channels.map((c) => c.platform))];
  return (
    <div className="absolute left-2 right-2 bottom-3 sm:left-4 sm:right-auto z-20 animate-slide-up pointer-events-none" role="status" aria-live="polite">
      <div className="glass-strong rounded-2xl px-3 py-2.5 flex items-center gap-3 max-w-full sm:max-w-sm" style={{ boxShadow: '0 0 30px rgba(201,175,55,0.25)' }}>
        <div className="w-11 h-11 rounded-full overflow-hidden border border-gold/50 bg-white/10 flex items-center justify-center flex-shrink-0">
          {spot.avatar ? <img src={spot.avatar} alt="" className="w-full h-full object-cover" /> : <span className="text-white/70 font-bold">{spot.name[0]?.toUpperCase()}</span>}
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-mono text-gold flex items-center gap-1 uppercase tracking-widest"><Sparkles className="w-3 h-3" /> Joining the stage</p>
          <p className="text-white font-semibold truncate">{spot.name}</p>
          {channels.length > 0 && (
            <p className="text-[11px] font-mono text-white/60 line-clamp-2">
              Also live on {channels.join(', ')}{spot.followers > 0 ? ` · ${fmtReach(spot.followers)} followers` : ''}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
