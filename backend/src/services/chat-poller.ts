/**
 * YouTube Live Chat polling service.
 *
 * When a stream has youtubeHandle set, this service:
 * 1. Finds the channel's active live stream via YouTube Data API
 * 2. Retrieves the activeLiveChatId from the video
 * 3. Polls liveChatMessages.list every 5s and broadcasts via WebSocket
 *
 * Requires YOUTUBE_API_KEY in env. Silently no-ops without it.
 */

import { broadcastChatMessage } from '../websocket';
import { logger } from '../config/logger';

const YT_API = 'https://www.googleapis.com/youtube/v3';
const POLL_MS = 5000;

interface PollState {
  timer: ReturnType<typeof setInterval>;
  pageToken?: string;
}

const active = new Map<string, PollState>(); // streamId → state

export async function startYouTubeChat(
  streamId: string,
  youtubeHandle: string,
): Promise<void> {
  if (!process.env.YOUTUBE_API_KEY) return;
  if (active.has(streamId)) return;

  try {
    const chatId = await resolveLiveChatId(youtubeHandle);
    if (!chatId) {
      logger.info(`[chat-poller] No active live chat found for ${youtubeHandle}`);
      return;
    }
    logger.info(`[chat-poller] Starting poll for stream ${streamId} chatId=${chatId}`);

    let pageToken: string | undefined;

    const timer = setInterval(async () => {
      try {
        const url = new URL(`${YT_API}/liveChat/messages`);
        url.searchParams.set('liveChatId', chatId);
        url.searchParams.set('part', 'snippet,authorDetails');
        url.searchParams.set('maxResults', '50');
        url.searchParams.set('key', process.env.YOUTUBE_API_KEY!);
        if (pageToken) url.searchParams.set('pageToken', pageToken);

        const res = await fetch(url.toString());
        if (!res.ok) return;
        const data = await res.json() as any;

        pageToken = data.nextPageToken;

        for (const item of (data.items || [])) {
          const msg = {
            id: item.id,
            streamId,
            source: 'youtube' as const,
            platform: 'youtube' as const,
            username: item.authorDetails?.displayName || 'Unknown',
            text: item.snippet?.displayMessage || '',
            timestamp: new Date(item.snippet?.publishedAt || Date.now()),
            avatarUrl: item.authorDetails?.profileImageUrl,
          };
          broadcastChatMessage(streamId, { type: 'chat_message', ...msg });
        }
      } catch (err) {
        logger.error('[chat-poller] poll error:', err);
      }
    }, POLL_MS);

    active.set(streamId, { timer, pageToken });
  } catch (err) {
    logger.error('[chat-poller] start error:', err);
  }
}

export function stopYouTubeChat(streamId: string): void {
  const state = active.get(streamId);
  if (state) {
    clearInterval(state.timer);
    active.delete(streamId);
    logger.info(`[chat-poller] Stopped poll for stream ${streamId}`);
  }
}

async function resolveLiveChatId(handle: string): Promise<string | null> {
  const key = process.env.YOUTUBE_API_KEY!;
  // Strip @ prefix if present
  const q = handle.startsWith('@') ? handle.slice(1) : handle;

  // 1. Search for the channel
  const searchUrl = new URL(`${YT_API}/search`);
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('type', 'channel');
  searchUrl.searchParams.set('maxResults', '1');
  searchUrl.searchParams.set('key', key);

  const searchRes = await fetch(searchUrl.toString());
  if (!searchRes.ok) return null;
  const searchData = await searchRes.json() as any;
  const channelId = searchData.items?.[0]?.id?.channelId;
  if (!channelId) return null;

  // 2. Find active live stream for the channel
  const liveUrl = new URL(`${YT_API}/search`);
  liveUrl.searchParams.set('part', 'snippet');
  liveUrl.searchParams.set('channelId', channelId);
  liveUrl.searchParams.set('eventType', 'live');
  liveUrl.searchParams.set('type', 'video');
  liveUrl.searchParams.set('maxResults', '1');
  liveUrl.searchParams.set('key', key);

  const liveRes = await fetch(liveUrl.toString());
  if (!liveRes.ok) return null;
  const liveData = await liveRes.json() as any;
  const videoId = liveData.items?.[0]?.id?.videoId;
  if (!videoId) return null;

  // 3. Get activeLiveChatId from the video
  const videoUrl = new URL(`${YT_API}/videos`);
  videoUrl.searchParams.set('part', 'liveStreamingDetails');
  videoUrl.searchParams.set('id', videoId);
  videoUrl.searchParams.set('key', key);

  const videoRes = await fetch(videoUrl.toString());
  if (!videoRes.ok) return null;
  const videoData = await videoRes.json() as any;
  return videoData.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null;
}
