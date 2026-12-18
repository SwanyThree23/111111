import { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '@/utils/api';

interface Leader { username: string; avatar?: string; attended: number; streak: number; bestStreak: number; xp: number; badges: string[] }

// Public community leaderboard: followers ranked by attendance, chat and support points (no money shown).
export default function LoyaltyBoard({ username }: { username: string }) {
  const [data, setData] = useState<{ streams: number; leaders: Leader[] } | null>(null);
  useEffect(() => { api.get(`/users/${username}/loyalty`).then((r) => setData(r.data)).catch(() => setData(null)); }, [username]);
  if (!data) return null;

  return (
    <div className="space-y-4">
      <h2 className="font-display text-xl tracking-wider text-white">COMMUNITY</h2>
      <div className="card space-y-3">
        {data.leaders.length === 0 ? (
          <p className="text-white/30 font-mono text-sm text-center py-4">Follow, watch and chat to climb the board.</p>
        ) : data.leaders.map((l, i) => (
          <div key={l.username} className="flex items-center gap-3">
            <span className="w-5 text-center font-mono text-xs text-white/30">{i + 1}</span>
            <div className="flex-1 min-w-0">
              <Link to={`/profile/${l.username}`} className="text-sm text-white/80 hover:text-gold truncate block">@{l.username}</Link>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {l.badges.map((b) => <span key={b} className="text-[9px] font-mono px-1.5 py-0.5 rounded-full border border-gold/30 text-gold/80">{b}</span>)}
              </div>
            </div>
            {l.streak >= 2 && <span className="flex items-center gap-0.5 text-xs font-mono text-orange-400 shrink-0" title="Current streak"><Flame className="w-3 h-3" />{l.streak}</span>}
            <span className="text-xs font-mono text-gold shrink-0 w-14 text-right">{l.xp} XP</span>
          </div>
        ))}
        <p className="text-[10px] font-mono text-white/25">
          Followers only · last 90 days · 10 XP per stream watched, 1 per chat message (max 200), 5 per $1 supported
        </p>
      </div>
    </div>
  );
}
