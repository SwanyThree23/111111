import { useState, useEffect, useRef, useCallback } from 'react';
import { Send, ArrowRightCircle, X, Eye, EyeOff, MessageSquare } from 'lucide-react';
import api from '@/utils/api';
import toast from 'react-hot-toast';

export interface BackstageSessionItem {
  id: string;
  guestName: string;
  status: string;
  joinedAt: string;
  user: { id: string; username: string; avatar: string | null } | null;
}

interface ChatLine {
  from: string;
  text: string;
  ts: number;
  isHost?: boolean;
}

interface Props {
  streamId: string;
  hostName: string;
  sendWsMessage: (msg: object) => void;
  wsLastMessage: any;
  onMoveToStage: (session: BackstageSessionItem) => void;
}

export default function BackstageRoom({ streamId, hostName, sendWsMessage, wsLastMessage, onMoveToStage }: Props) {
  const [sessions, setSessions] = useState<BackstageSessionItem[]>([]);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [loading, setLoading] = useState(true);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await api.get(`/backstage/${streamId}`);
      setSessions(res.data.sessions || []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [streamId]);

  useEffect(() => {
    fetchSessions();
    const interval = setInterval(fetchSessions, 8000);
    return () => clearInterval(interval);
  }, [fetchSessions]);

  // Listen for backstage events over WebSocket
  useEffect(() => {
    if (!wsLastMessage) return;
    const msg = wsLastMessage;

    if (msg.type === 'backstage_guest_joined') {
      setSessions((s) => {
        if (s.find((x) => x.id === msg.sessionId)) return s;
        return [...s, {
          id: msg.sessionId, guestName: msg.name, status: 'waiting',
          joinedAt: new Date().toISOString(), user: null,
        }];
      });
    }
    if (msg.type === 'backstage_participant_leave') {
      setSessions((s) => s.filter((x) => x.user?.id !== msg.userId));
    }
    if (msg.type === 'backstage_chat') {
      setChat((c) => [...c, { from: msg.from, text: msg.text, ts: msg.ts, isHost: msg.from === hostName }]);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [wsLastMessage, hostName]);

  const handleMoveToStage = async (session: BackstageSessionItem) => {
    try {
      await api.patch(`/backstage/${session.id}`, { action: 'move_to_stage' });
      setSessions((s) => s.filter((x) => x.id !== session.id));
      onMoveToStage(session);
      toast.success(`${session.guestName} moved to stage queue`);
    } catch {
      toast.error('Failed to move guest');
    }
  };

  const handleRemove = async (session: BackstageSessionItem) => {
    try {
      await api.patch(`/backstage/${session.id}`, { action: 'remove' });
      setSessions((s) => s.filter((x) => x.id !== session.id));
      toast(`${session.guestName} removed from backstage`);
    } catch {
      toast.error('Failed to remove guest');
    }
  };

  const sendChat = () => {
    if (!chatInput.trim()) return;
    sendWsMessage({ type: 'backstage_chat', streamId, from: hostName, text: chatInput.trim() });
    setChat((c) => [...c, { from: hostName, text: chatInput.trim(), ts: Date.now(), isHost: true }]);
    setChatInput('');
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="card flex items-center justify-center h-32">
        <span className="text-white/30 font-mono text-xs animate-pulse">Loading backstage…</span>
      </div>
    );
  }

  return (
    <div className="card space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
        <h3 className="font-mono text-sm text-white/60 uppercase tracking-widest">Backstage</h3>
        <span className="ml-auto text-[10px] font-mono text-white/30 bg-white/5 px-2 py-0.5 rounded-full border border-white/8">
          {sessions.length} waiting
        </span>
      </div>

      <p className="text-[11px] font-mono text-white/20">Guests here are hidden from viewers. Only you can hear and talk to them.</p>

      {/* Guest list */}
      {sessions.length > 0 ? (
        <div className="space-y-2">
          {sessions.map((session) => (
            <div key={session.id}
              className="flex items-center gap-2 bg-purple-900/10 border border-purple-800/20 rounded-xl px-3 py-2.5">
              <div className="w-7 h-7 rounded-full bg-purple-900/40 border border-purple-700/30 flex items-center justify-center flex-shrink-0">
                {session.user?.avatar
                  ? <img src={session.user.avatar} className="w-7 h-7 rounded-full object-cover" />
                  : <span className="text-purple-300 text-xs font-bold">{session.guestName[0]?.toUpperCase()}</span>
                }
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white/80 text-sm font-medium truncate">{session.guestName}</p>
                <p className="text-[10px] font-mono text-white/25">
                  joined {new Date(session.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  onClick={() => handleMoveToStage(session)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-green-800/30 border border-green-700/30 text-green-300 text-xs font-mono hover:bg-green-800/50 transition"
                  title="Move to stage"
                >
                  <ArrowRightCircle className="w-3 h-3" /> Stage
                </button>
                <button
                  onClick={() => handleRemove(session)}
                  className="p-1.5 rounded-lg bg-white/4 border border-white/8 text-white/30 hover:text-red-400 hover:border-red-800/30 hover:bg-red-900/20 transition"
                  title="Remove"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-5 gap-2">
          <EyeOff className="w-6 h-6 text-white/10" />
          <p className="text-white/20 font-mono text-xs text-center">No guests in backstage.<br />Share the backstage link to let guests wait here.</p>
        </div>
      )}

      {/* Private chat with backstage */}
      <div className="border-t border-white/6 pt-3">
        <div className="flex items-center gap-1.5 mb-2">
          <MessageSquare className="w-3 h-3 text-white/20" />
          <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Backstage Chat</p>
          <span className="text-[9px] font-mono text-purple-400/60 ml-1">private</span>
        </div>

        {/* Chat messages */}
        <div className="space-y-1 max-h-28 overflow-y-auto mb-2 pr-1">
          {chat.length === 0 && (
            <p className="text-[10px] font-mono text-white/15 text-center py-2">No messages yet</p>
          )}
          {chat.map((line, i) => (
            <div key={i} className={`flex gap-1.5 ${line.isHost ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] px-2 py-1 rounded-lg text-[11px] ${
                line.isHost
                  ? 'bg-gold/15 border border-gold/20 text-gold/80'
                  : 'bg-white/6 border border-white/8 text-white/60'
              }`}>
                {!line.isHost && <span className="text-[9px] font-mono text-white/30 block">{line.from}</span>}
                {line.text}
              </div>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        {/* Input */}
        <div className="flex gap-1.5">
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendChat()}
            placeholder="Message backstage…"
            className="flex-1 bg-white/5 border border-white/8 rounded-xl px-2.5 py-1.5 text-xs text-white/70 placeholder-white/20 outline-none focus:border-white/20"
            maxLength={200}
          />
          <button
            onClick={sendChat}
            disabled={!chatInput.trim()}
            className="p-1.5 rounded-xl bg-purple-800/30 border border-purple-700/30 text-purple-300 hover:bg-purple-800/50 transition disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
