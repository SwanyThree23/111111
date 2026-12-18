import { useCallback, useEffect, useState } from 'react';
import api from '@/utils/api';

export interface PollSnap {
  id: string; question: string; options: string[]; status: 'OPEN' | 'CLOSED'; pinned: boolean;
  counts: number[]; total: number; winner: number | null;
  recentVoters: { username: string; avatar?: string | null }[];
}

// Current poll for a room: fetched once, then replaced by every `poll_update` WebSocket snapshot.
export function usePoll(streamId: string | undefined, wsLastMsg?: { type?: string; poll?: PollSnap | null; streamId?: string } | null) {
  const [poll, setPoll] = useState<PollSnap | null>(null);
  const [myVote, setMyVote] = useState<number | null>(null);

  const load = useCallback(() => {
    if (!streamId) return;
    api.get(`/polls/${streamId}`).then((r) => { setPoll(r.data.poll); setMyVote(r.data.myVote ?? null); }).catch(() => setPoll(null));
  }, [streamId]);
  useEffect(load, [load]);

  useEffect(() => {
    if (wsLastMsg?.type !== 'poll_update' || wsLastMsg.streamId !== streamId) return;
    setPoll((prev) => {
      const next = wsLastMsg.poll ?? null;
      if (!next || !prev || prev.id !== next.id) setMyVote(null); // a different poll: your old vote doesn't carry over
      return next;
    });
    if (wsLastMsg.poll) load(); // re-sync my own vote for the new poll
  }, [wsLastMsg, streamId, load]);

  const vote = useCallback(async (optionIndex: number) => {
    if (!streamId) return;
    const r = await api.post(`/polls/${streamId}/vote`, { optionIndex });
    setPoll(r.data.poll); setMyVote(r.data.myVote);
  }, [streamId]);

  return { poll, myVote, vote, reload: load };
}

export const pct = (count: number, total: number) => (total ? Math.round((count / total) * 100) : 0);
