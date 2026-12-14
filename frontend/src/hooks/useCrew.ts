import { useEffect, useState, useCallback } from 'react';
import api from '@/utils/api';

export interface CrewMember {
  requestId: string; userId: string; username: string; avatar: string | null; slotId: string | null;
  pinned?: boolean; relayEnabled: boolean; platforms: string[]; followers: number; latency: number[];
}
export interface CrewData { hostFirst?: boolean; crew: CrewMember[]; totalReach: number; guestChannels: number }

// Host-side: on-stage guests in stage order. Polls every 5s and refreshes on relevant WS events.
export function useCrew(streamId: string | null | undefined, wsLastMsg?: any) {
  const [data, setData] = useState<CrewData>({ crew: [], totalReach: 0, guestChannels: 0 });
  const load = useCallback(async () => {
    if (!streamId) return;
    try { setData((await api.get(`/stage/${streamId}/crew`)).data); } catch { /* silent */ }
  }, [streamId]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const t = wsLastMsg?.type;
    if (t === 'guest_relay_changed' || t === 'stage_request_new' || t === 'stage_order') load();
  }, [wsLastMsg, load]);
  return { ...data, setCrew: (crew: CrewMember[]) => setData((d) => ({ ...d, crew })), reload: load };
}

export function fmtReach(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}
