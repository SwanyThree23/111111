import { useEffect, useState, useCallback } from 'react';
import { Radio, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';

interface Relay { userId: string; username: string; platforms: string[] }
interface Props { streamId: string; initialEnabled?: boolean; wsLastMsg?: any }

// Host-side control for Guest Destinations. Shows who is broadcasting and to which
// platforms. URLs and keys never reach the host: only platform labels.
export default function GuestDestinationsCard({ streamId, initialEnabled = false, wsLastMsg }: Props) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [relays, setRelays] = useState<Relay[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRelays((await api.get(`/stage/${streamId}/relays`)).data.relays || []); } catch { /* silent */ }
  }, [streamId]);

  useEffect(() => {
    api.get(`/streams/${streamId}`).then((r) => setEnabled(!!r.data?.stream?.allowGuestDestinations)).catch(() => setEnabled(initialEnabled));
  }, [streamId, initialEnabled]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (wsLastMsg?.type === 'guest_relay_changed') load(); }, [wsLastMsg, load]);

  const toggle = async () => {
    setBusy(true);
    try {
      await api.put(`/streams/${streamId}/guest-destinations`, { enabled: !enabled });
      setEnabled(!enabled);
      toast.success(!enabled ? 'Guests can now broadcast this show to their own channels' : 'Guest broadcasting turned off');
      load();
    } catch { toast.error('Could not update guest destinations'); }
    finally { setBusy(false); }
  };

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-gold" />
          <h3 className="font-mono text-sm text-white/60 uppercase tracking-widest">Guest Destinations</h3>
        </div>
        <button onClick={toggle} disabled={busy} aria-pressed={enabled}
          className={`px-3 py-1 rounded-lg border text-xs font-mono transition ${enabled ? 'bg-green-800/40 border-green-700/40 text-green-300' : 'bg-white/5 border-white/10 text-white/50'}`}>
          {enabled ? 'ON' : 'OFF'}
        </button>
      </div>
      <p className="text-[11px] font-mono text-white/30 leading-relaxed">
        Let on-stage guests rebroadcast this show to their own channels and bring their audience with them.
        Guests use their own stream keys. You never see or share keys.
      </p>
      {enabled && (
        <div className="space-y-1.5">
          {relays.length === 0 && <p className="text-[11px] font-mono text-white/20">No guest is broadcasting yet.</p>}
          {relays.map((r) => (
            <div key={r.userId} className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-lg px-3 py-2">
              <Users className="w-3.5 h-3.5 text-white/40" />
              <span className="text-sm text-white/80 flex-1 truncate">{r.username}</span>
              <span className="text-[10px] font-mono text-gold">{r.platforms.join(' · ')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
