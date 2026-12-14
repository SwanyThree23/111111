import { useEffect, useRef, useState, useCallback } from 'react';

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3001/ws';
const MAX_RETRIES = 10;

export function useWebSocket(
  streamId?: string,
  options: {
    onMessage?:    (msg: any) => void;
    onConnect?:    () => void;
    onDisconnect?: () => void;
    role?:         'host' | 'guest';
  } = {}
) {
  const [isConnected,   setIsConnected]   = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [reconnectCount, setReconnectCount] = useState(0);
  const [lastMessage,   setLastMessage]   = useState<any>(null);
  const wsRef         = useRef<WebSocket | null>(null);
  const reconnectRef  = useRef<ReturnType<typeof setTimeout>>();
  const attemptsRef   = useRef(0);
  const unmountedRef  = useRef(false);

  const connect = useCallback(() => {
    if (unmountedRef.current) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;
    try {
      const ws = new WebSocket(WS_URL);

      ws.onopen = () => {
        if (unmountedRef.current) { ws.close(); return; }
        setIsConnected(true);
        setIsReconnecting(false);
        attemptsRef.current = 0;
        setReconnectCount(0);
        if (streamId) ws.send(JSON.stringify({ type: 'subscribe', streamId, role: options.role ?? 'guest', token: localStorage.getItem('token') ?? undefined }));
        options.onConnect?.();
      };

      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          setLastMessage(msg);
          options.onMessage?.(msg);
        } catch { /* ignore malformed frames */ }
      };

      ws.onclose = () => {
        if (unmountedRef.current) return;
        setIsConnected(false);
        options.onDisconnect?.();
        if (attemptsRef.current < MAX_RETRIES) {
          const delay = Math.min(500 * 2 ** attemptsRef.current, 30_000);
          attemptsRef.current++;
          setReconnectCount(attemptsRef.current);
          setIsReconnecting(true);
          reconnectRef.current = setTimeout(connect, delay);
        } else {
          setIsReconnecting(false);
        }
      };

      ws.onerror = () => { /* onclose fires after */ };
      wsRef.current = ws;
    } catch { /* browser can't open WS */ }
  }, [streamId]); // eslint-disable-line react-hooks/exhaustive-deps

  const disconnect = useCallback(() => {
    if (reconnectRef.current) clearTimeout(reconnectRef.current);
    wsRef.current?.close();
    wsRef.current = null;
    setIsConnected(false);
    setIsReconnecting(false);
  }, []);

  const sendMessage = useCallback((msg: any) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      const needsAuth = msg && (msg.type === 'room_subscribe' || msg.type === 'backstage_join');
      const token = needsAuth ? localStorage.getItem('token') ?? undefined : undefined;
      wsRef.current.send(JSON.stringify(needsAuth ? { ...msg, token } : msg));
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    connect();
    return () => {
      unmountedRef.current = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect]);

  return { isConnected, isReconnecting, reconnectCount, lastMessage, sendMessage };
}
