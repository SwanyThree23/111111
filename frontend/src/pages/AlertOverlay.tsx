import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';

// ── Types ─────────────────────────────────────────────────────────────────────
interface Alert {
  id:        string;
  type:      'tip' | 'follow' | 'guest_join' | 'sub';
  username?: string;
  amount?:   number;    // cents
  message?:  string;
  guestName?:string;
  ts:        number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) || 'ws://localhost:3001/ws';
const DISPLAY_MS = 6000;

function usd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function AlertCard({ alert, onDone }: { alert: Alert; onDone: () => void }) {
  const [phase, setPhase] = useState<'in' | 'hold' | 'out'>('in');

  useEffect(() => {
    const t1 = setTimeout(() => setPhase('hold'), 400);
    const t2 = setTimeout(() => setPhase('out'),  DISPLAY_MS - 500);
    const t3 = setTimeout(onDone,                 DISPLAY_MS);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, []);

  const style: React.CSSProperties = {
    transition: 'all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
    opacity:    phase === 'hold' ? 1 : 0,
    transform:  phase === 'hold' ? 'translateY(0) scale(1)' : phase === 'in' ? 'translateY(32px) scale(0.9)' : 'translateY(-16px) scale(0.95)',
  };

  const isTip    = alert.type === 'tip';
  const isFollow = alert.type === 'follow';
  const isJoin   = alert.type === 'guest_join';

  return (
    <div
      style={style}
      className="mb-3 mx-auto w-80 rounded-2xl overflow-hidden shadow-2xl"
    >
      {/* Gradient header bar */}
      <div
        className={`h-1 w-full ${
          isTip    ? 'bg-gradient-to-r from-gold to-amber-400' :
          isFollow ? 'bg-gradient-to-r from-purple-500 to-pink-500' :
          isJoin   ? 'bg-gradient-to-r from-green-500 to-emerald-400' :
                     'bg-gradient-to-r from-blue-500 to-cyan-400'
        }`}
      />

      {/* Card body */}
      <div
        className="px-4 py-3 flex items-center gap-3"
        style={{ background: 'rgba(10,10,18,0.92)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.08)', borderTop: 'none' }}
      >
        {/* Icon */}
        <div
          className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 text-lg ${
            isTip    ? 'bg-gold/20 text-gold' :
            isFollow ? 'bg-purple-500/20 text-purple-300' :
            isJoin   ? 'bg-green-500/20 text-green-300' :
                       'bg-blue-500/20 text-blue-300'
          }`}
        >
          {isTip ? '💰' : isFollow ? '❤️' : isJoin ? '🎙️' : '⭐'}
        </div>

        {/* Text */}
        <div className="min-w-0 flex-1">
          <p className="text-white font-semibold text-sm leading-tight truncate">
            {isTip    && <><span className="text-gold">{alert.username}</span> tipped {usd(alert.amount ?? 0)}</>}
            {isFollow && <><span className="text-purple-300">{alert.username}</span> started following</>}
            {isJoin   && <><span className="text-green-300">{alert.guestName}</span> joined the stage</>}
            {alert.type === 'sub' && <><span className="text-blue-300">{alert.username}</span> subscribed</>}
          </p>
          {isTip && alert.message && (
            <p className="text-white/55 text-xs mt-0.5 truncate">"{alert.message}"</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function AlertOverlay() {
  const { viewKey } = useParams<{ viewKey: string }>();
  const [queue,    setQueue]    = useState<Alert[]>([]);
  const [current,  setCurrent]  = useState<Alert | null>(null);
  const queueRef = useRef<Alert[]>([]);
  const busyRef  = useRef(false);

  function enqueue(a: Alert) {
    queueRef.current = [...queueRef.current, a];
    if (!busyRef.current) pump();
  }

  function pump() {
    const next = queueRef.current.shift();
    if (!next) { busyRef.current = false; return; }
    busyRef.current = true;
    setCurrent(next);
    setQueue([...queueRef.current]);
  }

  function onDone() {
    setCurrent(null);
    setTimeout(pump, 200);
  }

  // WebSocket connection
  useEffect(() => {
    if (!viewKey) return;
    let ws: WebSocket;
    let closed = false;
    let streamId = '';

    async function connect() {
      if (closed) return;
      if (!streamId) {
        try {
          const r = await fetch(`/api/embed/${encodeURIComponent(viewKey!)}/info`);
          if (!r.ok) throw new Error('not found');
          streamId = (await r.json()).streamId;
        } catch { if (!closed) setTimeout(connect, 5000); return; }
        if (closed) return;
      }
      ws = new WebSocket(WS_URL);
      ws.onopen = () => {
        // Subscribe as a viewer so we receive alert broadcasts
        ws.send(JSON.stringify({ type: 'subscribe', streamId, role: 'guest' }));
      };
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'alert') {
            enqueue({
              id:        `${Date.now()}-${Math.random()}`,
              type:      msg.alertType,
              ts:        msg.timestamp,
              ...msg.data,
            });
          }
        } catch {}
      };
      ws.onclose = () => { if (!closed) setTimeout(connect, 3000); };
    }

    connect();
    return () => { closed = true; ws?.close(); };
  }, [viewKey]);

  return (
    // Transparent background — OBS Browser Source shows the page over the stream
    <div
      className="fixed bottom-6 right-6 w-80 pointer-events-none z-50"
      style={{ fontFamily: "'Inter', sans-serif" }}
    >
      {current && <AlertCard key={current.id} alert={current} onDone={onDone} />}
    </div>
  );
}
