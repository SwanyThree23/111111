import { useState, useCallback } from 'react';
import { Mic, MicOff, Volume2, VolumeX, X, ArrowUpCircle, Crown, Disc, Square } from 'lucide-react';
import { PanelSlot } from '@/components/ParticipantTile';
import toast from 'react-hot-toast';

interface HostControlEntry {
  slotId: string;
  label: string;
  participantId: string;
  isHost: boolean;
  muted: boolean;
  volume: number;   // 0-100
}

interface Props {
  panelSlots: PanelSlot[];
  sendWsMessage: (msg: object) => void;
  streamId: string;
  onKickSlot: (slotId: string) => void;
  onMoveToBackstage?: (slotId: string) => void;
  onStartRecording?: (slotId: string) => void;
  onStopRecording?:  (slotId: string) => void;
  recordingIds?: Set<string>;
}

export default function HostControlsPanel({
  panelSlots, sendWsMessage, streamId, onKickSlot,
  onMoveToBackstage, onStartRecording, onStopRecording, recordingIds,
}: Props) {
  const activeSlots = panelSlots.filter((s) => s.type !== 'empty' && s.participantId);

  const [controls, setControls] = useState<Record<string, { muted: boolean; volume: number }>>({});

  const getCtrl = (id: string) => controls[id] ?? { muted: false, volume: 80 };

  const updateCtrl = useCallback((participantId: string, patch: Partial<{ muted: boolean; volume: number }>) => {
    setControls((c) => ({ ...c, [participantId]: { ...getCtrl(participantId), ...patch } }));
  }, [controls]);

  const handleMuteToggle = (slot: PanelSlot) => {
    if (!slot.participantId) return;
    const next = !getCtrl(slot.participantId).muted;
    updateCtrl(slot.participantId, { muted: next });
    sendWsMessage({
      type: 'host_control',
      streamId,
      targetUserId: slot.participantId,
      action: next ? 'mute' : 'unmute',
    });
    toast(`${slot.label} ${next ? 'muted' : 'unmuted'}`);
  };

  const handleVolume = (slot: PanelSlot, vol: number) => {
    if (!slot.participantId) return;
    updateCtrl(slot.participantId, { volume: vol });
    sendWsMessage({
      type: 'host_control',
      streamId,
      targetUserId: slot.participantId,
      action: 'set_volume',
      value: vol,
    });
  };

  const handleKick = (slot: PanelSlot) => {
    if (!slot.participantId) return;
    sendWsMessage({
      type: 'host_control',
      streamId,
      targetUserId: slot.participantId,
      action: 'kick',
    });
    onKickSlot(slot.id);
    toast(`${slot.label} removed from panel`);
  };

  const handleMoveToBackstage = (slot: PanelSlot) => {
    if (!slot.participantId) return;
    sendWsMessage({
      type: 'host_control',
      streamId,
      targetUserId: slot.participantId,
      action: 'move_to_backstage',
    });
    onMoveToBackstage?.(slot.id);
    toast(`${slot.label} moved to backstage`);
  };

  if (activeSlots.length === 0) {
    return (
      <div className="card flex flex-col items-center justify-center py-8 gap-2">
        <Crown className="w-7 h-7 text-white/10" />
        <p className="text-white/20 font-mono text-xs text-center">No active guests.<br />Controls appear when guests join.</p>
      </div>
    );
  }

  return (
    <div className="card space-y-3">
      <div className="flex items-center gap-2">
        <Crown className="w-4 h-4 text-gold" />
        <h3 className="font-mono text-sm text-white/60 uppercase tracking-widest">Host Controls</h3>
        <span className="ml-auto text-[10px] font-mono text-white/30">{activeSlots.length} guest{activeSlots.length !== 1 ? 's' : ''}</span>
      </div>

      <div className="space-y-2">
        {activeSlots.map((slot) => {
          const ctrl = getCtrl(slot.participantId!);
          return (
            <div key={slot.id} className="bg-white/4 border border-white/8 rounded-xl p-3 space-y-2">
              {/* Guest name + host badge */}
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0">
                  <span className="text-white/50 text-[10px] font-bold">{slot.label?.[0]?.toUpperCase()}</span>
                </div>
                <span className="text-white/80 text-sm font-medium flex-1 truncate">{slot.label}</span>
                {slot.isHost && (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-gold/20 text-gold border border-gold/20">HOST</span>
                )}
                <span className="text-[9px] font-mono text-white/20">{slot.id.replace('slot-', '#')}</span>
              </div>

              {/* Volume slider */}
              <div className="flex items-center gap-2">
                {ctrl.volume === 0
                  ? <VolumeX className="w-3.5 h-3.5 text-white/30 flex-shrink-0" />
                  : <Volume2  className="w-3.5 h-3.5 text-white/40 flex-shrink-0" />
                }
                <input
                  type="range"
                  min={0} max={100} step={5}
                  value={ctrl.volume}
                  onChange={(e) => handleVolume(slot, Number(e.target.value))}
                  disabled={slot.isHost}
                  className="flex-1 h-1 accent-gold cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                />
                <span className="text-[10px] font-mono text-white/30 w-6 text-right">{ctrl.volume}</span>
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-1.5">
                {/* Mute toggle */}
                <button
                  onClick={() => handleMuteToggle(slot)}
                  disabled={slot.isHost}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono transition flex-1 justify-center disabled:opacity-30 disabled:cursor-not-allowed ${
                    ctrl.muted
                      ? 'bg-red-900/40 border-red-700/40 text-red-300'
                      : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10'
                  }`}
                >
                  {ctrl.muted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                  {ctrl.muted ? 'Unmute' : 'Mute'}
                </button>

                {/* Record toggle */}
                {(onStartRecording || onStopRecording) && !slot.isHost && (
                  (() => {
                    const recKey = slot.userId || slot.participantId || slot.id;
                    const isRec  = recordingIds?.has(recKey) ?? false;
                    return (
                      <button
                        onClick={() => isRec ? onStopRecording?.(slot.id) : onStartRecording?.(slot.id)}
                        title={isRec ? 'Stop recording' : 'Start recording'}
                        className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono transition ${
                          isRec
                            ? 'bg-red-700/50 border-red-600/50 text-red-300 hover:bg-red-700/70'
                            : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10'
                        }`}
                      >
                        {isRec ? <Square className="w-3 h-3" /> : <Disc className="w-3 h-3" />}
                      </button>
                    );
                  })()
                )}

                {/* Move to backstage */}
                {onMoveToBackstage && !slot.isHost && (
                  <button
                    onClick={() => handleMoveToBackstage(slot)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg border border-white/10 bg-white/5 text-white/40 text-xs font-mono hover:bg-white/10 transition"
                    title="Move to backstage"
                  >
                    <ArrowUpCircle className="w-3 h-3" />
                  </button>
                )}

                {/* Kick */}
                {!slot.isHost && (
                  <button
                    onClick={() => handleKick(slot)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg border border-red-800/30 bg-red-900/20 text-red-400 text-xs font-mono hover:bg-red-900/40 transition"
                    title="Remove from panel"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
