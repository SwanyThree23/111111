/**
 * Twitch chat ingestion over anonymous, read-only IRC (no OAuth needed).
 * Joins the channel as a justinfan* user, parses PRIVMSG lines and re-broadcasts them
 * into the stream's WebSocket room. Reconnects with backoff while the stream is live.
 */
import WebSocket from 'ws';
import { broadcastChatMessage } from '../websocket';
import { logger } from '../config/logger';
import { TWITCH_CHANNEL_RE, parseIrcLine } from './twitch-irc';

export { TWITCH_CHANNEL_RE };

const IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';
interface Session { ws?: WebSocket; closed: boolean; retries: number; timer?: ReturnType<typeof setTimeout> }
const sessions = new Map<string, Session>();

function connect(streamId: string, channel: string, s: Session): void {
  if (s.closed) return;
  const ws = new WebSocket(IRC_URL);
  s.ws = ws;

  ws.on('open', () => {
    s.retries = 0;
    ws.send('CAP REQ :twitch.tv/tags');
    ws.send('PASS SCHMOOPIIE');
    ws.send(`NICK justinfan${Math.floor(10000 + Math.random() * 80000)}`);
    ws.send(`JOIN #${channel.toLowerCase()}`);
  });

  ws.on('message', (data) => {
    for (const line of data.toString().split('\r\n')) {
      if (!line) continue;
      if (line.startsWith('PING')) { ws.send('PONG :tmi.twitch.tv'); continue; }
      const msg = parseIrcLine(line);
      if (!msg) continue;
      broadcastChatMessage(streamId, {
        type: 'chat_message',
        id: msg.id,
        streamId,
        source: 'twitch',
        platform: 'twitch',
        username: msg.username,
        text: msg.text,
        timestamp: new Date(),
      });
    }
  });

  const retry = () => {
    if (s.closed) return;
    const delay = Math.min(30000, 1000 * 2 ** s.retries++);
    s.timer = setTimeout(() => connect(streamId, channel, s), delay);
  };
  ws.on('close', retry);
  ws.on('error', (err) => { logger.warn(`[twitch-chat] ${channel}: ${err.message}`); ws.close(); });
}

export function startTwitchChat(streamId: string, channel: string): void {
  if (!TWITCH_CHANNEL_RE.test(channel) || sessions.has(streamId)) return;
  const s: Session = { closed: false, retries: 0 };
  sessions.set(streamId, s);
  logger.info(`[twitch-chat] joining #${channel} for stream ${streamId}`);
  connect(streamId, channel, s);
}

export function stopTwitchChat(streamId: string): void {
  const s = sessions.get(streamId);
  if (!s) return;
  s.closed = true;
  if (s.timer) clearTimeout(s.timer);
  s.ws?.close();
  sessions.delete(streamId);
}
