import { useState, useEffect, useRef, useCallback } from 'react';
import { Send, Pin, PinOff, Youtube, Twitch, MessageSquare, Settings2 } from 'lucide-react';
import { useAuth } from '@/utils/auth';

interface ChatMsg {
  id:        string;
  username:  string;
  message:   string;
  platform:  'internal' | 'youtube' | 'twitch' | 'kick' | string;
  avatarUrl?: string;
  isPinned?: boolean;
  timestamp: string | number;
}

interface Props {
  streamId:   string;
  isHost?:    boolean;
  wsSend:     (msg: object) => void;
  wsLastMsg:  any;
}

const PLATFORM_COLORS: Record<string, string> = {
  youtube:  'bg-red-700/80 text-white',
  twitch:   'bg-purple-700/80 text-white',
  kick:     'bg-green-700/80 text-white',
  internal: 'bg-white/10 text-white/60',
};

const PLATFORM_ICONS: Record<string, React.ReactNode> = {
  youtube:  <Youtube  className="w-2.5 h-2.5" />,
  twitch:   <Twitch   className="w-2.5 h-2.5" />,
  kick:     <span className="text-[8px] font-bold">K</span>,
  internal: <MessageSquare className="w-2.5 h-2.5" />,
};

function PlatformBadge({ platform }: { platform: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9px] font-mono ${PLATFORM_COLORS[platform] ?? PLATFORM_COLORS.internal}`}>
      {PLATFORM_ICONS[platform] ?? null}
      {platform !== 'internal' && platform.slice(0, 2).toUpperCase()}
    </span>
  );
}

export default function UnifiedChatPanel({ streamId, isHost, wsSend, wsLastMsg }: Props) {
  const [messages, setMessages]       = useState<ChatMsg[]>([]);
  const [pinnedText, setPinnedText]   = useState<string | null>(null);
  const [pinnedId,   setPinnedId]     = useState<string | null>(null);
  const [text,       setText]         = useState('');
  const [sending,    setSending]      = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [ytHandle,   setYtHandle]     = useState('');
  const [twitchCh,   setTwitchCh]     = useState('');
  const [kickCh,     setKickCh]       = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const { user }  = useAuth();
  const token     = localStorage.getItem('token');

  // Load history
  useEffect(() => {
    if (!streamId) return;
    fetch(`/api/chat/${streamId}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.messages) setMessages(d.messages);
        const pinned = d.messages?.find((m: ChatMsg) => m.isPinned);
        if (pinned) { setPinnedText(pinned.message); setPinnedId(pinned.id); }
      })
      .catch(() => {});
  }, [streamId, token]);

  // WebSocket new messages
  useEffect(() => {
    if (!wsLastMsg) return;
    if (wsLastMsg.type === 'chat_message' && wsLastMsg.streamId === streamId) {
      const d = wsLastMsg.data;
      if (d?.type === 'pin_update') {
        setPinnedText(d.pinnedText ?? null);
        setPinnedId(d.pinnedId ?? null);
        if (d.pinnedId) {
          setMessages(prev => prev.map(m => ({ ...m, isPinned: m.id === d.pinnedId })));
        } else {
          setMessages(prev => prev.map(m => ({ ...m, isPinned: false })));
        }
        return;
      }
      setMessages(prev => {
        if (prev.some(m => m.id === d.id)) return prev;
        return [...prev.slice(-199), d];
      });
    }
  }, [wsLastMsg, streamId]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  const send = useCallback(async () => {
    if (!text.trim() || sending) return;
    const draft = text.trim();
    setText('');
    setSending(true);
    try {
      await fetch(`/api/chat/${streamId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message: draft }),
      });
    } finally { setSending(false); }
  }, [text, sending, streamId, token]);

  const pinMessage = useCallback(async (msg: ChatMsg) => {
    if (!isHost) return;
    if (msg.isPinned) {
      await fetch(`/api/chat/${streamId}/pin`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    } else {
      await fetch(`/api/chat/${streamId}/pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messageId: msg.id }),
      });
    }
  }, [isHost, streamId, token]);

  const saveSources = useCallback(async () => {
    await fetch(`/api/chat/${streamId}/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ youtubeHandle: ytHandle, twitchChannel: twitchCh, kickChannel: kickCh }),
    });
    setShowSources(false);
  }, [streamId, token, ytHandle, twitchCh, kickCh]);

  const myName = user?.username || '';

  return (
    <div className="flex flex-col h-full bg-obsidian/40">

      {/* Sources settings modal */}
      {showSources && (
        <div className="absolute inset-0 z-20 bg-obsidian/95 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <p className="text-white font-semibold text-sm">Chat Sources</p>
            <button onClick={() => setShowSources(false)} className="text-white/40 hover:text-white text-lg leading-none">×</button>
          </div>
          {[
            { label: 'YouTube channel handle', value: ytHandle, onChange: setYtHandle, placeholder: 'UCxxxxxx or @handle' },
            { label: 'Twitch channel',         value: twitchCh, onChange: setTwitchCh, placeholder: 'channelname'           },
            { label: 'Kick channel',            value: kickCh,   onChange: setKickCh,   placeholder: 'channelname'           },
          ].map(f => (
            <div key={f.label}>
              <label className="text-white/50 text-xs font-mono block mb-1">{f.label}</label>
              <input
                value={f.value}
                onChange={e => f.onChange(e.target.value)}
                placeholder={f.placeholder}
                className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 outline-none focus:border-gold/60 placeholder-white/20 font-mono"
              />
            </div>
          ))}
          <button
            onClick={saveSources}
            className="bg-gold/80 hover:bg-gold text-black font-semibold text-sm px-4 py-2 rounded-lg transition-colors mt-1"
          >
            Save
          </button>
          <p className="text-white/25 text-xs font-mono">
            SeeWhy will pull chat from these channels and merge it here.
          </p>
        </div>
      )}

      {/* Pinned message */}
      {pinnedText && (
        <div className="flex items-start gap-2 px-3 py-2 bg-gold/10 border-b border-gold/20 flex-shrink-0">
          <Pin className="w-3 h-3 text-gold flex-shrink-0 mt-0.5" />
          <p className="text-white/80 text-xs flex-1 leading-snug">{pinnedText}</p>
          {isHost && (
            <button
              onClick={() => fetch(`/api/chat/${streamId}/pin`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })}
              className="text-white/30 hover:text-white/70 flex-shrink-0"
            >
              <PinOff className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2 min-h-0">
        {messages.length === 0 && (
          <p className="text-white/20 text-xs font-mono text-center py-4">No messages yet</p>
        )}
        {messages.map((msg, i) => {
          const isOwn = msg.username === myName;
          return (
            <div
              key={msg.id || i}
              className={`flex gap-1.5 group ${isOwn ? 'flex-row-reverse' : ''}`}
            >
              <div className="w-6 h-6 rounded-full bg-gradient-to-br from-burgundy to-gold/60 flex items-center justify-center text-[9px] font-bold text-white flex-shrink-0">
                {msg.username[0]?.toUpperCase() || '?'}
              </div>
              <div className={`flex flex-col gap-0.5 max-w-[78%] ${isOwn ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-white/40 text-[10px] font-mono">{msg.username}</span>
                  {msg.platform !== 'internal' && <PlatformBadge platform={msg.platform} />}
                  {msg.isPinned && <Pin className="w-2.5 h-2.5 text-gold" />}
                </div>
                <div className={`px-2.5 py-1.5 rounded-xl text-xs leading-snug ${
                  isOwn
                    ? 'bg-gradient-to-br from-burgundy to-burgundy/80 text-white'
                    : 'bg-white/8 border border-white/10 text-white/85'
                }`}>
                  {msg.message}
                </div>
              </div>
              {/* Host pin action on hover */}
              {isHost && !isOwn && (
                <button
                  onClick={() => pinMessage(msg)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-white/30 hover:text-gold flex-shrink-0 self-center"
                  title={msg.isPinned ? 'Unpin' : 'Pin message'}
                >
                  {msg.isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                </button>
              )}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="flex-shrink-0 px-3 py-2 border-t border-white/10 flex gap-2 items-center">
        {isHost && (
          <button
            onClick={() => setShowSources(true)}
            className="p-1.5 text-white/30 hover:text-white/70 rounded transition-colors flex-shrink-0"
            title="Configure chat sources"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
        )}
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Message..."
          className="flex-1 bg-white/8 border border-white/10 text-white text-xs px-3 py-2 rounded-xl outline-none focus:border-gold/40 placeholder-white/25 font-mono min-w-0"
        />
        <button
          onClick={send}
          disabled={!text.trim() || sending}
          className="p-2 bg-burgundy hover:bg-burgundy/80 rounded-xl disabled:opacity-40 transition flex-shrink-0"
        >
          <Send className="w-3.5 h-3.5 text-white" />
        </button>
      </div>
    </div>
  );
}
