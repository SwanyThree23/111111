import { WebSocketServer, WebSocket } from 'ws';
import { prisma } from './server';
import { canProduceStream } from './middleware/workspace';
import { openViewerSession, closeViewerSession } from './services/viewer-sessions';
import { logger } from './config/logger';
import jwt from 'jsonwebtoken';

interface Client {
  ws: WebSocket;
  streamId?: string;
  roomId?: string;
  userId?: string;
  role?: 'host' | 'guest';  // set when subscribing
  closed?: boolean;
  sessionId?: string;       // open ViewerSession row (signed-in viewers only)
  pingSentAt?: number;
  rtt: number[];            // recent connection round-trip samples (ms), oldest first
}

const RTT_HISTORY = 30;

const clients = new Set<Client>();

function verifyToken(token: unknown): string | undefined {
  if (typeof token !== 'string' || !token) return undefined;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback-secret') as { id?: string };
    return decoded.id;
  } catch {
    return undefined;
  }
}

// Host = verified user who owns the stream they are subscribed to.
function isHost(client: Client, streamId: unknown): boolean {
  return client.role === 'host' && !!client.userId && client.streamId === streamId;
}

// Real-time viewer count per stream (streamId → count)
const viewerCounts = new Map<string, number>();

function incrementViewers(streamId: string): number {
  const n = (viewerCounts.get(streamId) ?? 0) + 1;
  viewerCounts.set(streamId, n);
  return n;
}

function decrementViewers(streamId: string): number {
  const n = Math.max(0, (viewerCounts.get(streamId) ?? 1) - 1);
  if (n === 0) viewerCounts.delete(streamId);
  else viewerCounts.set(streamId, n);
  return n;
}

export function setupWebSocket(wss: WebSocketServer): void {
  wss.on('connection', (ws: WebSocket) => {
    const client: Client = { ws, rtt: [] };
    clients.add(client);
    logger.info(`WebSocket client connected. Total: ${clients.size}`);

    ws.on('message', (data: Buffer) => {
      try {
        const msg = JSON.parse(data.toString());
        switch (msg.type) {
          // ── Stream subscriptions ──────────────────────────────
          case 'subscribe': {
            if (typeof msg.streamId !== 'string') break;
            if (client.streamId) { // re-subscribe: drop the previous count
              decrementViewers(client.streamId);
            }
            closeViewerSession(client.sessionId); client.sessionId = undefined;
            // Identity comes from a verified JWT only. Never trust client userId/role.
            client.userId = verifyToken(msg.token);
            client.role   = 'guest';
            client.streamId = msg.streamId;
            if (client.userId) {
              const sid = msg.streamId, uid = client.userId;
              openViewerSession(sid, uid).then((id) => {
                // The client may have moved on while the row was being written.
                if (id && !client.closed && client.streamId === sid && client.userId === uid && !client.sessionId) client.sessionId = id;
                else if (id) closeViewerSession(id);
              });
            }
            const count = incrementViewers(msg.streamId);
            ws.send(JSON.stringify({ type: 'subscribed', streamId: msg.streamId }));
            broadcast(msg.streamId, { type: 'viewer_count', streamId: msg.streamId, count });
            prisma.stream.updateMany({
              where: { id: msg.streamId },
              data:  { currentViewers: count },
            }).catch(() => { /* ignore */ });
            if (msg.role === 'host' && client.userId) {
              const sid = msg.streamId;
              const uid = client.userId;
              prisma.stream.findUnique({ where: { id: sid }, select: { userId: true, workspaceId: true } })
                .then(async (st) => (st && await canProduceStream(uid, st)) ? st : null)
                .then((owned) => {
                  if (owned && client.streamId === sid && client.userId === uid) {
                    client.role = 'host';
                    ws.send(JSON.stringify({ type: 'host_verified', streamId: sid }));
                  }
                })
                .catch(() => { /* stays guest */ });
            }
            break;
          }
          case 'unsubscribe': {
            closeViewerSession(client.sessionId); client.sessionId = undefined;
            if (client.streamId) {
              const count = decrementViewers(client.streamId);
              broadcast(client.streamId, { type: 'viewer_count', streamId: client.streamId, count });
              prisma.stream.updateMany({
                where: { id: client.streamId },
                data:  { currentViewers: count },
              }).catch(() => { /* ignore */ });
              client.streamId = undefined;
            }
            ws.send(JSON.stringify({ type: 'unsubscribed' }));
            break;
          }

          // ── Watch Party room subscriptions ────────────────────
          case 'room_subscribe':
            if (typeof msg.roomId !== 'string') break;
            client.roomId = msg.roomId;
            client.userId = verifyToken(msg.token) ?? client.userId;
            ws.send(JSON.stringify({ type: 'room_subscribed', roomId: msg.roomId }));
            break;
          case 'room_unsubscribe':
            client.roomId = undefined;
            ws.send(JSON.stringify({ type: 'room_unsubscribed' }));
            break;

          // ── Watch Party host-to-room relay ────────────────────
          case 'room_video_sync':
          case 'room_slot_update':
          case 'room_meta_update':
          case 'room_participant_join':
          case 'room_participant_leave':
            // Only authenticated members of that room may relay into it
            if (client.userId && typeof msg.roomId === 'string' && client.roomId === msg.roomId) {
              broadcastRoom(msg.roomId, msg, ws);
            }
            break;

          // ── Backstage channel ─────────────────────────────────
          case 'backstage_join':
            // Guest joins the backstage waiting room for a stream
            if (!client.userId || typeof msg.streamId !== 'string') break;
            client.roomId = 'backstage:' + msg.streamId;
            broadcastRoom('backstage:' + msg.streamId,
              { type: 'backstage_participant_join', userId: client.userId, name: String(msg.name ?? '').slice(0, 60), sessionId: msg.sessionId },
              ws);
            ws.send(JSON.stringify({ type: 'backstage_joined', streamId: msg.streamId }));
            break;

          case 'backstage_leave':
            if (client.roomId?.startsWith('backstage:')) {
              broadcastRoom(client.roomId,
                { type: 'backstage_participant_leave', userId: client.userId },
                ws);
              client.roomId = undefined;
            }
            break;

          case 'backstage_chat':
            // Host or backstage guest sends a message visible only in backstage
            if (client.userId && typeof msg.streamId === 'string' && client.roomId === 'backstage:' + msg.streamId) {
              broadcastRoom('backstage:' + msg.streamId, {
                type: 'backstage_chat',
                from: client.userId,
                text: String(msg.text ?? '').slice(0, 500),
                ts:   Date.now(),
              });
            }
            break;

          // ── Host control relay ─────────────────────────────────
          // Host sends control commands; server relays to target guest only
          case 'host_control':
            // action: 'mute' | 'unmute' | 'set_volume' | 'kick' | 'move_to_stage'
            if (isHost(client, msg.streamId) && msg.targetUserId) {
              sendToUser(msg.targetUserId, msg.streamId, {
                type:   'host_control',
                action: msg.action,
                value:  msg.value,  // volume 0-100 for set_volume
              });
            }
            break;

          // ── Watch Party sync (host → all stream subscribers) ──
          case 'watch_sync':
            // Host broadcasts YouTube slot state; relay to all stream viewers
            if (isHost(client, msg.streamId)) {
              broadcast(msg.streamId, {
                type:      'watch_sync',
                slotId:    msg.slotId,
                videoId:   msg.videoId,
                isPlaying: msg.isPlaying,
                currentTime: msg.currentTime,
                ts:        Date.now(),
              });
            }
            break;

          // stage_request pushes are server-originated only (see notifyHost)

          case 'ping':
            ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
            break;

          default:
            logger.warn(`Unknown WS message type: ${msg.type}`);
        }
      } catch {
        logger.warn('Failed to parse WebSocket message');
      }
    });

    ws.on('pong', () => {
      if (client.pingSentAt) {
        client.rtt.push(Date.now() - client.pingSentAt);
        if (client.rtt.length > RTT_HISTORY) client.rtt.shift();
        client.pingSentAt = undefined;
      }
    });

    ws.on('close', () => {
      client.closed = true;
      closeViewerSession(client.sessionId); client.sessionId = undefined;
      if (client.streamId) {
        const count = decrementViewers(client.streamId);
        broadcast(client.streamId, { type: 'viewer_count', streamId: client.streamId, count });
        prisma.stream.updateMany({
          where: { id: client.streamId },
          data:  { currentViewers: count },
        }).catch(() => { /* ignore */ });
      }
      clients.delete(client);
      logger.info(`WebSocket client disconnected. Total: ${clients.size}`);
    });

    ws.on('error', (err) => {
      logger.error('WebSocket error:', err);
      client.closed = true;
      closeViewerSession(client.sessionId); client.sessionId = undefined;
      if (client.streamId) {
        const count = decrementViewers(client.streamId);
        broadcast(client.streamId, { type: 'viewer_count', streamId: client.streamId, count });
      }
      clients.delete(client);
    });

    ws.send(JSON.stringify({ type: 'connected', timestamp: Date.now() }));
  });
}

// ── Broadcast to all subscribers of a stream ─────────────────────────────────
function broadcast(streamId: string, payload: object): void {
  const msg = JSON.stringify(payload);
  for (const client of clients) {
    if (client.streamId === streamId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

// ── Broadcast to all subscribers of a watch party room ───────────────────────
function broadcastRoom(roomId: string, payload: object, exclude?: WebSocket): void {
  const msg = JSON.stringify(payload);
  for (const client of clients) {
    if (
      client.roomId === roomId &&
      client.ws.readyState === WebSocket.OPEN &&
      client.ws !== exclude
    ) {
      client.ws.send(msg);
    }
  }
}

// ── Public helpers ────────────────────────────────────────────────────────────
export function broadcastMetrics(streamId: string, metrics: object): void {
  broadcast(streamId, { type: 'metrics', streamId, data: metrics, timestamp: Date.now() });
}

export function broadcastStreamStatus(streamId: string, status: string): void {
  broadcast(streamId, { type: 'stream_status', streamId, status, timestamp: Date.now() });
}

export function broadcastChatMessage(streamId: string, message: object): void {
  broadcast(streamId, { type: 'chat_message', streamId, data: message, timestamp: Date.now() });
}

export function broadcastRoomEvent(roomId: string, event: object): void {
  broadcastRoom(roomId, event);
}

export function broadcastPoll(streamId: string, poll: object | null): void {
  broadcast(streamId, { type: 'poll_update', streamId, poll, timestamp: Date.now() });
}

// ── Alert broadcast ───────────────────────────────────────────────────────
// alertType: 'tip' | 'follow' | 'guest_join' | 'sub'
export function broadcastAlert(streamId: string, alertType: string, data: object): void {
  broadcast(streamId, { type: 'alert', streamId, alertType, data, timestamp: Date.now() });
}

export function getConnectedClientsCount(): number {
  return clients.size;
}

export function getViewerCount(streamId: string): number {
  return viewerCounts.get(streamId) ?? 0;
}

// Send a message to a specific user on a specific stream
function sendToUser(userId: string, streamId: string, payload: object): void {
  const msg = JSON.stringify(payload);
  for (const client of clients) {
    if (
      client.userId === userId &&
      client.streamId === streamId &&
      client.ws.readyState === WebSocket.OPEN
    ) {
      client.ws.send(msg);
    }
  }
}

// Broadcast to the host of a stream (role === 'host')
function broadcastToHost(streamId: string, payload: object): void {
  const msg = JSON.stringify(payload);
  for (const client of clients) {
    if (
      client.streamId === streamId &&
      client.role === 'host' &&
      client.ws.readyState === WebSocket.OPEN
    ) {
      client.ws.send(msg);
    }
  }
}

export function broadcastHostControl(streamId: string, targetUserId: string, action: string, value?: number): void {
  sendToUser(targetUserId, streamId, { type: 'host_control', action, value });
}

// Server-originated pushes to a verified host / a verified user
export function notifyHost(streamId: string, payload: object): void {
  broadcastToHost(streamId, payload);
}

export function notifyUser(streamId: string, userId: string, payload: object): void {
  sendToUser(userId, streamId, payload);
}

// Protocol-level ping every 5s: this measures client↔server connection latency, not media latency.
setInterval(() => {
  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN && c.userId && c.streamId) {
      c.pingSentAt = Date.now();
      try { c.ws.ping(); } catch { /* closing */ }
    }
  }
}, 5000).unref();

export function getLatencyHistory(streamId: string, userIds: string[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const c of clients) {
    if (c.streamId === streamId && c.userId && userIds.includes(c.userId) && c.rtt.length) out[c.userId] = [...c.rtt];
  }
  return out;
}

export function broadcastGuestSpotlight(streamId: string, data: object): void {
  broadcast(streamId, { type: 'guest_spotlight', streamId, data, timestamp: Date.now() });
}

export function broadcastStageOrder(streamId: string, order: string[]): void {
  broadcast(streamId, { type: 'stage_order', streamId, order });
}

export function broadcastStageRequestUpdate(streamId: string, event: object): void {
  broadcastToHost(streamId, event);
}
