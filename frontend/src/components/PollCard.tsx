import { Link, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { BarChart3, Trophy } from 'lucide-react';
import { useAuth } from '@/utils/auth';
import { usePoll, pct, PollSnap } from '@/hooks/usePoll';

function VoterStack({ voters, total }: { voters: PollSnap['recentVoters']; total: number }) {
  if (total === 0) return <span className="text-[10px] font-mono text-white/30">No votes yet</span>;
  return (
    <div className="flex items-center gap-2" aria-label={`${total} votes`}>
      <div className="flex -space-x-2">
        {voters.slice(0, 5).map((v) => (
          <img key={v.username} title={`@${v.username}`} alt={v.username}
               src={v.avatar || `https://api.dicebear.com/8.x/initials/svg?seed=${encodeURIComponent(v.username)}`}
               className="w-6 h-6 rounded-full border-2 border-obsidian bg-obsidian animate-slide-up" />
        ))}
      </div>
      <span className="text-[10px] font-mono text-white/40">{total} {total === 1 ? 'vote' : 'votes'}</span>
    </div>
  );
}

// Viewer poll card: live results, tap to vote, avatar stack of the newest voters.
export default function PollCard({ streamId, wsLastMsg }: { streamId: string; wsLastMsg?: object | null }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { poll, myVote, vote } = usePoll(streamId, wsLastMsg as never);
  if (!poll || poll.status !== 'OPEN') return null;

  const tap = (i: number) => vote(i).catch((e: { response?: { data?: { error?: string } } }) => toast.error(e.response?.data?.error || 'Vote failed'));

  return (
    <div className="rounded-2xl border border-gold/30 bg-gold/5 p-3 space-y-2" role="group" aria-label="Poll">
      <p className="flex items-center gap-2 text-[10px] font-mono text-gold uppercase"><BarChart3 className="w-3.5 h-3.5" /> Live poll</p>
      <p className="text-sm font-medium text-white">{poll.question}</p>
      <div className="space-y-1.5">
        {poll.options.map((o, i) => {
          const p = pct(poll.counts[i], poll.total);
          const mine = myVote === i;
          return (
            <button key={i} onClick={() => tap(i)} disabled={!user} aria-pressed={mine}
                    className={`relative w-full min-h-[44px] rounded-xl border overflow-hidden text-left px-3 text-sm ${mine ? 'border-gold/60' : 'border-white/10'} disabled:cursor-default`}>
              <span className="absolute inset-y-0 left-0 bg-gold/20 transition-all duration-500" style={{ width: `${p}%` }} />
              <span className="relative flex justify-between gap-2 text-white/90"><span className="truncate">{o}</span><span className="font-mono text-xs text-white/60">{p}%</span></span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2">
        <VoterStack voters={poll.recentVoters} total={poll.total} />
        {!user && <Link to="/login" state={{ from: pathname }} className="text-[10px] font-mono text-gold underline">Sign in to vote</Link>}
      </div>
    </div>
  );
}

// Winning option shown over the video once the host pins a closed poll.
export function PollStageBanner({ streamId, wsLastMsg }: { streamId: string; wsLastMsg?: object | null }) {
  const { poll } = usePoll(streamId, wsLastMsg as never);
  if (!poll || poll.status !== 'CLOSED' || !poll.pinned) return null;
  const w = poll.winner;
  return (
    <div className="absolute left-3 right-3 bottom-3 z-10 rounded-2xl border border-gold/40 bg-black/75 backdrop-blur p-3 animate-slide-up" role="status">
      <p className="text-[10px] font-mono text-white/50 truncate">{poll.question}</p>
      <p className="flex items-center gap-2 text-white font-display tracking-wide">
        <Trophy className="w-4 h-4 text-gold shrink-0" />
        <span className="truncate">{w === null ? (poll.total ? 'It\'s a tie' : 'No votes') : poll.options[w]}</span>
        {w !== null && <span className="ml-auto font-mono text-gold text-sm shrink-0">{pct(poll.counts[w], poll.total)}%</span>}
      </p>
      <p className="text-[10px] font-mono text-white/40">{poll.total} {poll.total === 1 ? 'vote' : 'votes'}</p>
    </div>
  );
}
