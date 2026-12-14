import { useState, useEffect, useCallback } from 'react';
import { Users, CheckCircle, X, Clock, Mic, MicOff, Volume2, VolumeX, Crown } from 'lucide-react';
import api from '@/utils/api';
import toast from 'react-hot-toast';

export interface StageRequestItem {
  id: string;
  guestName: string;
  status: 'pending' | 'approved' | 'rejected' | 'left';
  requestedAt: string;
  slotId: string | null;
  user: { id: string; username: string; avatar: string | null } | null;
}

interface Props {
  streamId: string;
  onApprove: (requestId: string, slotId: string) => void;
  onKick: (requestId: string) => void;
  availableSlots: string[];
  refreshSignal?: unknown;
}

export default function StageQueue({ streamId, onApprove, onKick, availableSlots, refreshSignal }: Props) {
  const [queue, setQueue] = useState<StageRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mutedSlots, setMutedSlots] = useState<Record<string, boolean>>({});

  const fetchQueue = useCallback(async () => {
    try {
      const res = await api.get(`/stage/${streamId}/queue`);
      setQueue(res.data.queue || []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [streamId]);

  useEffect(() => {
    fetchQueue();
    const interval = setInterval(fetchQueue, 5000);
    return () => clearInterval(interval);
  }, [fetchQueue]);

  useEffect(() => { if (refreshSignal) fetchQueue(); }, [refreshSignal, fetchQueue]);

  const handleApprove = async (req: StageRequestItem) => {
    const slot = availableSlots[0];
    if (!slot) { toast.error('No empty panel slots available'); return; }
    try {
      await api.patch(`/stage/${req.id}`, { status: 'approved', slotId: slot });
      onApprove(req.id, slot);
      setQueue((q) => q.map((r) => r.id === req.id ? { ...r, status: 'approved', slotId: slot } : r));
      toast.success(`${req.guestName} moved to stage`);
    } catch {
      toast.error('Failed to approve request');
    }
  };

  const handleReject = async (req: StageRequestItem) => {
    try {
      await api.patch(`/stage/${req.id}`, { status: 'rejected' });
      setQueue((q) => q.filter((r) => r.id !== req.id));
    } catch {
      toast.error('Failed to reject request');
    }
  };

  const handleKick = async (req: StageRequestItem) => {
    try {
      await api.delete(`/stage/${req.id}`);
      onKick(req.id);
      setQueue((q) => q.filter((r) => r.id !== req.id));
      toast(`${req.guestName} removed from stage`);
    } catch {
      toast.error('Failed to remove guest');
    }
  };

  const toggleMute = (slotId: string) => {
    setMutedSlots((m) => ({ ...m, [slotId]: !m[slotId] }));
  };

  const pending  = queue.filter((r) => r.status === 'pending');
  const onStage  = queue.filter((r) => r.status === 'approved');

  if (loading) {
    return (
      <div className="card flex items-center justify-center h-32">
        <span className="text-white/30 font-mono text-xs animate-pulse">Loading queue…</span>
      </div>
    );
  }

  return (
    <div className="card space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-gold" />
          <h3 className="font-mono text-sm text-white/60 uppercase tracking-widest">Stage Queue</h3>
        </div>
        <div className="flex items-center gap-3 text-xs font-mono">
          {pending.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-burgundy/30 border border-burgundy-light/30 text-red-300">
              {pending.length} waiting
            </span>
          )}
          <span className="text-white/30">{onStage.length} on stage</span>
        </div>
      </div>

      {/* Pending requests */}
      {pending.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Waiting to Join</p>
          {pending.map((req) => (
            <div key={req.id}
              className="flex items-center gap-3 bg-white/4 border border-white/8 rounded-xl px-3 py-2.5">
              <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0">
                {req.user?.avatar
                  ? <img src={req.user.avatar} className="w-7 h-7 rounded-full object-cover" />
                  : <span className="text-white/50 text-xs font-bold">{req.guestName[0]?.toUpperCase()}</span>
                }
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white/90 text-sm font-medium truncate">{req.guestName}</p>
                <div className="flex items-center gap-1 text-[10px] font-mono text-white/30">
                  <Clock className="w-2.5 h-2.5" />
                  <span>{new Date(req.requestedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  onClick={() => handleApprove(req)}
                  disabled={availableSlots.length === 0}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-green-800/40 border border-green-700/40 text-green-300 text-xs font-mono hover:bg-green-800/60 transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <CheckCircle className="w-3 h-3" /> Bring on stage
                </button>
                <button
                  onClick={() => handleReject(req)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white/40 text-xs font-mono hover:bg-white/10 transition"
                >
                  <X className="w-3 h-3" /> Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* On-stage guests */}
      {onStage.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest">On Stage</p>
          {onStage.map((req) => (
            <div key={req.id}
              className="flex items-center gap-3 bg-green-900/10 border border-green-800/20 rounded-xl px-3 py-2.5">
              <div className="w-2 h-2 rounded-full bg-green-400 flex-shrink-0 animate-pulse" />
              <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0">
                {req.user?.avatar
                  ? <img src={req.user.avatar} className="w-7 h-7 rounded-full object-cover" />
                  : <span className="text-white/50 text-xs font-bold">{req.guestName[0]?.toUpperCase()}</span>
                }
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white/90 text-sm font-medium truncate">{req.guestName}</p>
                {req.slotId && <p className="text-[10px] font-mono text-white/30">Slot {req.slotId.replace('slot-', '')}</p>}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {req.slotId && (
                  <button
                    onClick={() => toggleMute(req.slotId!)}
                    className={`p-1.5 rounded-lg border transition ${mutedSlots[req.slotId]
                      ? 'bg-red-900/40 border-red-700/40 text-red-300'
                      : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10'}`}
                    title={mutedSlots[req.slotId] ? 'Unmute' : 'Mute'}
                  >
                    {mutedSlots[req.slotId] ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  </button>
                )}
                <button
                  onClick={() => handleKick(req)}
                  className="p-1.5 rounded-lg bg-red-900/30 border border-red-800/30 text-red-400 hover:bg-red-900/50 transition"
                  title="Remove from stage"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {pending.length === 0 && onStage.length === 0 && (
        <div className="flex flex-col items-center justify-center py-6 gap-2">
          <Users className="w-8 h-8 text-white/10" />
          <p className="text-white/20 font-mono text-xs text-center">No guests waiting.<br />Share the guest link to invite people.</p>
        </div>
      )}
    </div>
  );
}
