import { useState, useEffect } from 'react';
import {
  Eye, EyeOff, MessageSquare, Activity, Cpu, Scissors, Users,
  Megaphone, Edit3, AlertTriangle, Zap, Play, Square,
} from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { RoleGate } from '@/components/RoleGate';
import { Stream, ChatMessage as ChatMessageType } from '@/types';
import api from '@/utils/api';
import { useWebSocket } from '@/hooks/useWebSocket';

type CardId = 'preview' | 'chat' | 'activity' | 'health';
const CARD_LABELS: Record<CardId, string> = {
  preview: 'Stream Preview',
  chat: 'Live Chat & Moderation',
  activity: 'Real-Time Alerts',
  health: 'Stream Health',
};

function loadLayout(): Record<CardId, boolean> {
  try {
    const saved = localStorage.getItem('livecontrol_cards');
    return saved ? JSON.parse(saved) : { preview: true, chat: true, activity: true, health: true };
  } catch {
    return { preview: true, chat: true, activity: true, health: true };
  }
}

export default function LiveControlRoom() {
  const { workspace, can } = useWorkspace();
  const { sendMessage, lastMessage } = useWebSocket();
  const [visibleCards, setVisibleCards] = useState<Record<CardId, boolean>>(loadLayout);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [activeStream, setActiveStream] = useState<Stream | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessageType[]>([]);
  const [activityLog, setActivityLog] = useState<{ id: string; text: string; at: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [followerOnly, setFollowerOnly] = useState(false);

  useEffect(() => {
    if (!workspace) return;
    api.get(`/workspaces/${workspace.slug}/streams`)
      .then(({ data }) => {
        setStreams(data);
        const live = data.find((s: Stream) => s.isLive || s.status === 'LIVE');
        if (live) setActiveStream(live);
      })
      .catch(() => {});
  }, [workspace]);

  // Subscribe to websocket events for the active stream
  useEffect(() => {
    if (!activeStream) return;
    sendMessage?.({ type: 'subscribe', streamId: activeStream.id });
    return () => { sendMessage?.({ type: 'unsubscribe', streamId: activeStream.id }); };
  }, [activeStream, sendMessage]);

  useEffect(() => {
    if (!lastMessage) return;
    if (lastMessage.type === 'chat' && lastMessage.data) {
      setChatMessages((prev) => [lastMessage.data, ...prev].slice(0, 100));
    }
    if (lastMessage.type === 'viewer_count' && activeStream) {
      setActiveStream((s) => s ? { ...s, currentViewers: lastMessage.data?.count ?? s.currentViewers } : s);
    }
  }, [lastMessage, activeStream]);

  const toggleCard = (id: CardId) => {
    setVisibleCards((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem('livecontrol_cards', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const addActivity = (text: string) => {
    setActivityLog((prev) => [{ id: Date.now().toString(), text, at: new Date().toLocaleTimeString() }, ...prev].slice(0, 50));
  };

  const handleToggleFollowerOnly = async () => {
    const next = !followerOnly;
    setFollowerOnly(next);
    addActivity(`Chat mode: ${next ? 'Follower-only' : 'Everyone'}`);
  };

  const handleAdBreak = () => {
    addActivity('Ad break triggered');
    // actual API call would go here
  };

  const handleUpdateTitle = async () => {
    if (!activeStream) return;
    const title = prompt('New stream title:', activeStream.title);
    if (!title || title === activeStream.title) return;
    try {
      await api.patch(`/streams/${activeStream.id}`, { title });
      setActiveStream((s) => s ? { ...s, title } : s);
      addActivity(`Title updated: "${title}"`);
    } catch {}
  };

  const handleClipHighlight = () => {
    addActivity('Highlight clip marked');
  };

  if (!workspace) return null;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Zap className="w-6 h-6 text-gold" /> Live Control
          </h1>
          <p className="text-white/40 text-sm mt-1">
            {activeStream
              ? <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />Live: {activeStream.title}</span>
              : 'No active stream'}
          </p>
        </div>

        {/* Card toggles */}
        <div className="flex flex-wrap gap-2">
          {(Object.keys(CARD_LABELS) as CardId[]).map((id) => (
            <button
              key={id}
              onClick={() => toggleCard(id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono border transition ${
                visibleCards[id]
                  ? 'bg-white/10 border-white/20 text-white'
                  : 'bg-transparent border-white/5 text-white/30'
              }`}
            >
              {visibleCards[id] ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              {CARD_LABELS[id]}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Actions toolbar */}
      <div
        className="flex flex-wrap gap-2 p-4 rounded-2xl border border-white/10 mb-6"
        style={{ background: 'rgba(255,255,255,0.02)' }}
      >
        <span className="text-[10px] font-mono text-white/30 uppercase tracking-widest self-center mr-2">Quick Actions</span>

        <RoleGate action="broadcast.manage">
          <button onClick={handleClipHighlight} className="quick-action">
            <Scissors className="w-3.5 h-3.5" /> Clip Highlight
          </button>
        </RoleGate>

        <RoleGate action="chat.moderate">
          <button
            onClick={handleToggleFollowerOnly}
            className={`quick-action ${followerOnly ? 'bg-gold/20 border-gold/40 text-gold' : ''}`}
          >
            <Users className="w-3.5 h-3.5" />
            {followerOnly ? 'Follower-Only: ON' : 'Follower-Only: OFF'}
          </button>
        </RoleGate>

        <RoleGate action="ad.trigger">
          <button onClick={handleAdBreak} className="quick-action">
            <Megaphone className="w-3.5 h-3.5" /> Run Ad Break
          </button>
        </RoleGate>

        <RoleGate action="stream.update_meta">
          <button onClick={handleUpdateTitle} className="quick-action">
            <Edit3 className="w-3.5 h-3.5" /> Update Title
          </button>
        </RoleGate>
      </div>

      {/* Stream selector if no active stream */}
      {!activeStream && streams.length > 0 && (
        <div
          className="p-4 rounded-2xl border border-white/10 mb-6"
          style={{ background: 'rgba(255,255,255,0.02)' }}
        >
          <p className="text-sm text-white/50 mb-3">Select a stream to monitor:</p>
          <div className="flex flex-wrap gap-2">
            {streams.slice(0, 6).map((s) => (
              <button
                key={s.id}
                onClick={() => setActiveStream(s)}
                className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-sm text-white/70 hover:text-white transition"
              >
                {s.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 12-column modular grid */}
      <div className="grid grid-cols-12 gap-4">

        {/* Stream Preview — col-span 7 */}
        {visibleCards.preview && (
          <div className="col-span-12 lg:col-span-7 rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
              <Play className="w-4 h-4 text-gold" />
              <span className="text-sm font-semibold text-white">Stream Preview</span>
              {activeStream?.isLive && (
                <span className="ml-auto flex items-center gap-1 text-[10px] font-mono text-red-400 bg-red-900/20 px-2 py-0.5 rounded-full border border-red-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" /> LIVE
                </span>
              )}
            </div>
            <div className="aspect-video bg-black/50 flex items-center justify-center relative">
              {activeStream ? (
                <div className="text-center">
                  <div className="w-16 h-16 bg-burgundy/30 rounded-2xl flex items-center justify-center mx-auto mb-3">
                    <Play className="w-8 h-8 text-white/60" />
                  </div>
                  <p className="text-white/60 text-sm">{activeStream.title}</p>
                  <p className="text-white/30 text-xs mt-1 font-mono">
                    {activeStream.currentViewers ?? 0} viewers
                  </p>
                </div>
              ) : (
                <div className="text-center">
                  <Square className="w-10 h-10 text-white/20 mx-auto mb-2" />
                  <p className="text-white/30 text-sm">No active stream</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Stream Health — col-span 5 */}
        {visibleCards.health && (
          <div className="col-span-12 lg:col-span-5 rounded-2xl border border-white/10" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
              <Cpu className="w-4 h-4 text-blue-400" />
              <span className="text-sm font-semibold text-white">Stream Health</span>
            </div>
            <div className="p-4 space-y-4">
              <HealthStat label="Viewers" value={String(activeStream?.currentViewers ?? 0)} unit="live" color="green" />
              <HealthStat label="Status" value={activeStream?.status ?? 'IDLE'} unit="" color={activeStream?.isLive ? 'red' : 'white'} />
              <HealthStat label="Category" value={activeStream?.category ?? '—'} unit="" color="blue" />
              {activeStream && (
                <>
                  <HealthStat label="Started" value={activeStream.startedAt ? new Date(activeStream.startedAt).toLocaleTimeString() : '—'} unit="" color="white" />
                </>
              )}
              {!activeStream && (
                <p className="text-white/30 text-sm text-center py-4">No stream selected</p>
              )}
            </div>
          </div>
        )}

        {/* Chat & Moderation — col-span 7 */}
        {visibleCards.chat && (
          <div className="col-span-12 lg:col-span-7 rounded-2xl border border-white/10 flex flex-col" style={{ background: 'rgba(255,255,255,0.02)', maxHeight: 400 }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
              <MessageSquare className="w-4 h-4 text-green-400" />
              <span className="text-sm font-semibold text-white">Live Chat</span>
              {followerOnly && (
                <span className="ml-auto text-[10px] font-mono px-2 py-0.5 rounded-full bg-gold/10 border border-gold/30 text-gold">Follower-Only</span>
              )}
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-0">
              {chatMessages.length === 0 && (
                <p className="text-white/20 text-sm text-center py-6">No messages yet</p>
              )}
              {chatMessages.map((msg) => (
                <div key={msg.id} className="flex items-start gap-2 group">
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-semibold text-gold mr-2">{msg.username}</span>
                    <span className="text-sm text-white/70">{msg.message}</span>
                  </div>
                  <RoleGate action="chat.moderate">
                    <button className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-900/30 text-white/30 hover:text-red-400 transition">
                      <AlertTriangle className="w-3 h-3" />
                    </button>
                  </RoleGate>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Activity / Alerts — col-span 5 */}
        {visibleCards.activity && (
          <div className="col-span-12 lg:col-span-5 rounded-2xl border border-white/10 flex flex-col" style={{ background: 'rgba(255,255,255,0.02)', maxHeight: 400 }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
              <Activity className="w-4 h-4 text-yellow-400" />
              <span className="text-sm font-semibold text-white">Alerts & Activity</span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
              {activityLog.length === 0 && (
                <p className="text-white/20 text-sm text-center py-6">No activity yet</p>
              )}
              {activityLog.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2">
                  <span className="text-[10px] font-mono text-white/30 mt-0.5 flex-shrink-0">{entry.at}</span>
                  <span className="text-sm text-white/60">{entry.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function HealthStat({ label, value, unit, color }: { label: string; value: string; unit: string; color: string }) {
  const colorMap: Record<string, string> = {
    green: 'text-green-400', red: 'text-red-400', blue: 'text-blue-400', white: 'text-white/70',
  };
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-white/40 font-mono">{label}</span>
      <span className={`text-sm font-semibold ${colorMap[color] ?? 'text-white/70'}`}>
        {value} <span className="text-xs font-normal text-white/30">{unit}</span>
      </span>
    </div>
  );
}
