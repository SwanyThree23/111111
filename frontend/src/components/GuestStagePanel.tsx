import { useEffect, useState, useCallback } from 'react';
import { Hand, Radio, ExternalLink, Share2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';
import DestinationsManager from '@/components/DestinationsManager';

interface Me {
  request: { id: string; status: 'pending' | 'approved'; slotId: string | null; relayEnabled: boolean } | null;
  guestUrl: string | null;
  allowGuestDestinations: boolean;
  destinationCount: number;
}
interface Props { streamId: string; wsLastMsg?: any; shareUrl?: string }

// Viewer-side: raise hand, one-tap join once approved, and (if the host allows it)
// broadcast the show to your own channels.
export default function GuestStagePanel({ streamId, wsLastMsg, shareUrl }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [showDest, setShowDest] = useState(false);

  const load = useCallback(async () => {
    try { setMe((await api.get(`/stage/${streamId}/me`)).data); } catch { /* silent */ }
  }, [streamId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = wsLastMsg?.type;
    if (t === 'stage_approved' || t === 'stage_rejected' || t === 'stage_removed' || t === 'guest_relay_status') {
      if (t === 'stage_approved') toast.success("You're approved. Tap Join stage.");
      if (t === 'stage_removed') toast('You were removed from the stage');
      load();
    }
  }, [wsLastMsg, load]);

  const raise = async () => {
    setBusy(true);
    try { await api.post('/stage/request', { streamId }); await load(); toast.success('Hand raised'); }
    catch { toast.error('Could not raise your hand'); }
    finally { setBusy(false); }
  };
  const lower = async () => {
    if (!me?.request) return;
    setBusy(true);
    try { await api.delete(`/stage/${me.request.id}`); await load(); }
    catch { toast.error('Could not update'); }
    finally { setBusy(false); }
  };
  const setRelay = async (enabled: boolean) => {
    setBusy(true);
    try { await api.put(`/stage/${streamId}/relay`, { enabled }); await load(); toast.success(enabled ? 'Broadcasting to your channels' : 'Stopped broadcasting'); }
    catch (e: any) { toast.error(e?.response?.data?.error || 'Could not change broadcasting'); }
    finally { setBusy(false); }
  };

  const status = me?.request?.status;

  return (
    <div className="card space-y-3">
      <h3 className="font-mono text-xs text-white/50 uppercase tracking-widest flex items-center gap-2">
        <Hand className="w-4 h-4 text-gold" /> Join the show
      </h3>

      {!status && (
        <button onClick={raise} disabled={busy} className="btn-primary w-full text-sm flex items-center justify-center gap-2">
          <Hand className="w-4 h-4" /> Raise hand
        </button>
      )}

      {status === 'pending' && (
        <div className="space-y-2">
          <p className="text-xs font-mono text-white/50">Hand raised. Waiting for the host…</p>
          <button onClick={lower} disabled={busy} className="btn-ghost w-full text-xs">Lower hand</button>
        </div>
      )}

      {status === 'approved' && (
        <div className="space-y-3">
          {me?.guestUrl && (
            <a href={me.guestUrl} target="_blank" rel="noopener noreferrer"
               className="btn-gold w-full text-sm flex items-center justify-center gap-2">
              <ExternalLink className="w-4 h-4" /> Join stage
            </a>
          )}
          <button onClick={lower} disabled={busy} className="btn-ghost w-full text-xs">Leave stage</button>

          {me?.allowGuestDestinations && (
            <div className="border-t border-white/8 pt-3 space-y-2">
              <p className="text-[11px] font-mono text-white/40 leading-relaxed">
                The host lets guests rebroadcast this show to their own channels. Your keys stay on the server and are never shown to anyone.
                Turning this on sends the host&apos;s live video and audio to your channels until you turn it off or leave.
              </p>
              {me.destinationCount === 0 && (
                <p className="text-[11px] font-mono text-amber-300/80">Add a destination below first.</p>
              )}
              <button
                onClick={() => setRelay(!me.request!.relayEnabled)}
                disabled={busy || (!me.request!.relayEnabled && me.destinationCount === 0)}
                className={`w-full text-sm flex items-center justify-center gap-2 px-3 py-2 rounded-lg border transition disabled:opacity-40 ${me.request!.relayEnabled ? 'bg-green-800/40 border-green-700/40 text-green-300' : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'}`}>
                <Radio className="w-4 h-4" /> {me.request!.relayEnabled ? 'Broadcasting to my channels (tap to stop)' : 'Broadcast to my channels'}
              </button>
              <button onClick={() => setShowDest((v) => !v)} className="btn-ghost w-full text-xs">
                {showDest ? 'Hide' : 'Manage'} my destinations
              </button>
              {showDest && <DestinationsManager />}
            </div>
          )}
        </div>
      )}

      {shareUrl && (
        <button
          onClick={async () => {
            if (navigator.share) { try { await navigator.share({ title: 'Join me live', url: shareUrl }); return; } catch { /* fall through */ } }
            navigator.clipboard.writeText(shareUrl); toast.success('Room link copied');
          }}
          className="btn-ghost w-full text-xs flex items-center justify-center gap-2">
          <Share2 className="w-3.5 h-3.5" /> Share room link
        </button>
      )}
    </div>
  );
}
