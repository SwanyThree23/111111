import { WebSocketServer, WebSocket } from 'ws';
import { prisma } from './server';
import { logger } from './config/logger';

interface Client {
  ws: WebSocket;
  streamId?: string;
  roomId?: string;
  userId?: string;
  role?: 'host' | 'guest';  // set when subscribing
}

const clients = new Set<Client>();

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
    const client: Client = { ws };
    clients.add(client);
    logger.info(`WebSocket client connected. Total: ${clients.size}`);

    ws.on('message', (data: Buffer) => {
      try {
        const msg = JSON.parse(data.toString());
        switch (msg.type) {
          // ── Stream subscriptions ──────────────────────────────
          case 'subscribe': {
            client.streamId = msg.streamId;
            client.userId   = msg.userId;
            client.role     = msg.role ?? 'guest';
            const count = incrementViewers(msg.streamId);
            ws.send(JSON.stringify({ type: 'subscribed', streamId: msg.streamId }));
            broadcast(msg.streamId, { type: 'viewer_count', streamId: msg.streamId, count });
            prisma.stream.updateMany({
              where: { id: msg.streamId },
              data:  { currentViewers: count },
            }).catch(() => { /* ignore */ });
            break;
          }
          case 'unsubscribe': {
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
            client.roomId = msg.roomId;
            client.userId = msg.userId;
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
            if (msg.roomId) broadcastRoom(msg.roomId, msg, ws);
            break;

          // ── Backstage channel ─────────────────────────────────
          case 'backstage_join':
            // Guest joins the backstage waiting room for a stream
            client.roomId = 'backstage:' + msg.streamId;
            client.userId = msg.userId;
            broadcastRoom('backstage:' + msg.streamId,
              { type: 'backstage_participant_join', userId: msg.userId, name: msg.name, sessionId: msg.sessionId },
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
            if (msg.streamId) {
              broadcastRoom('backstage:' + msg.streamId, {
                type: 'backstage_chat',
                from: msg.from,
                text: msg.text,
                ts:   Date.now(),
              });
            }
            break;

          // ── Host control relay ─────────────────────────────────
          // Host sends control commands; server relays to target guest only
          case 'host_control':
            // action: 'mute' | 'unmute' | 'set_volume' | 'kick' | 'move_to_stage'
            if (msg.streamId && msg.targetUserId) {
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
            if (msg.streamId) {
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

          // ── Stage queue realtime push ──────────────────────────
          case 'stage_request':
            // Guest notifies host of a new stage request
            if (msg.streamId) {
              broadcastToHost(msg.streamId, {
                type:      'stage_request_new',
                requestId: msg.requestId,
                name:      msg.name,
                userId:    msg.userId,
              });
            }
            break;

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

    ws.on('close', () => {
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

export function broadcastStageRequestUpdate(streamId: string, event: object): void {
  broadcastToHost(streamId, event);
}
