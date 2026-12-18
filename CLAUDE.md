# SeeWhy LIVE — CLAUDE.md

Multi-tenant live creator dashboard. TypeScript strict, React 18, Tailwind CSS, Node/Express, Prisma v5 + PostgreSQL, LiveKit SFU, BullMQ workers.

## Repository layout

```
frontend/   React + Vite + Tailwind
backend/    Node/Express + Prisma
```

## Commands

```bash
# Frontend
cd frontend && npm run dev        # Vite dev server
cd frontend && npx tsc --noEmit   # Type check (must be 0 errors)
cd frontend && npm run build       # Vite production build

# Backend
cd backend && npm run dev         # ts-node-dev
cd backend && npx tsc --noEmit    # Type check (must be 0 errors)
cd backend && node_modules/.bin/prisma generate  # Regen Prisma client after schema changes
```

## Always after schema changes

1. Add SQL to `backend/prisma/migrations/<YYYYMMDD_name>/migration.sql`
2. Run `cd backend && node_modules/.bin/prisma generate`
3. Run `npx tsc --noEmit` on both sides — fix all errors before committing

## Design tokens (Tailwind)

| Token | Use |
|-------|-----|
| `bg-obsidian` / `bg-obsidian-100` | Page / card backgrounds |
| `text-gold` / `border-gold` | Accent, host badge, CTA |
| `bg-burgundy` | Primary buttons, live badge |
| `font-display` | Uppercase headings |
| `font-mono` | Labels, stats, code |

Dark-first. No light mode.

## Auth & RBAC

- JWT in `Authorization: Bearer` header
- Middleware: `authenticateToken(req: AuthRequest, res, next)` — sets `req.user`
- Optional: `optionalAuth` — sets `req.user` if token present, continues either way
- Workspace roles: `owner | admin | editor | producer | moderator | viewer`. `producer` has only `stage.produce` (+ update_meta, alerts, analytics/stream view): no start/stop, delete, billing or team. `canProduceStream(userId, stream)` (middleware/workspace.ts) lets the stream owner or a workspace member with `stage.produce` run the stage (queue, approve/remove, order, pin, crew, relays, WS host role). A producer-facing studio UI for someone else's room is not built yet
- `can(action)` hook from `WorkspaceContext`

## Security rules (never violate)

- Stream destination keys: encrypted AES-256-GCM server-side (`backend/src/utils/encrypt.ts`). Never return `streamKeyEnc` in API responses.
- Do not copy VDO.Ninja source code. Take ideas only.
- Keys stay server-side; guests never see them.
- Keys live on `User` (`streamKey`, `viewKey`) and are copied onto each new Stream, so OBS and overlay URLs stay stable. Key lookups use the newest matching stream (`orderBy createdAt desc`). `POST /api/streams/rotate-key` rotates only the publish key (blocked while live).
- `streamKey` is the SECRET publish credential (RTMP key, WHIP bearer). Never put it in a shareable URL. Public embed/WHEP/alert URLs use `Stream.viewKey`.

## What's been built

### Infrastructure
- Multi-tenant workspace system (Workspace, WorkspaceMember, AuditLog)
- JWT auth, RBAC middleware, WorkspaceContext React provider
- BullMQ workers: metrics, cleanup, notifications
- WebSocket server with stream subscriptions, room channels, backstage channel
- Auto-reconnect WebSocket hook (10 retries, exponential backoff)

### Live broadcast (GoLive.tsx)
- 20-slot panel grid (5-col) with ParticipantTile
- Stage queue: guest requests → host approves → slot filled
- Backstage room: private holding area before stage
- Host controls panel: per-guest mute/volume/kick/move-to-backstage/record
- Audio Pro mode: stereo, bitrate 128/192/320k, echo/noise/AGC toggles
- Scene switcher: camera / screen / panel / spotlight

### Streaming
- fluent-ffmpeg relay to multiple RTMP destinations
- StreamDestination model: AES-256-GCM encrypted keys, 10-destination limit
- WHIP ingest endpoint (`POST /api/whip/:streamKey`, secret key) — OBS 30+ publish
- WHEP watch endpoint (`GET /api/whep/:viewKey`, public key) — viewer playback
- LiveKit SFU tokens for both WHIP and WHEP

### Guest Destinations & stage
- Host opt-in per stream (`PUT /api/streams/:id/guest-destinations`); approved guests opt in themselves (`PUT /api/stage/:streamId/relay`). One independent ffmpeg per guest (`services/guest-relay.ts`) copies the host's `live/<streamKey>` input to that guest's own `StreamDestination` rows. Keys are decrypted only at spawn; host sees platform labels only (`GET /stage/:streamId/relays`). Max 10 guest relays/stream; stopped on leave/kick/stream stop; restarted when the guest edits destinations
- Custom destination URLs must be public `rtmp(s)://` (`isSafeRtmpUrl`): no file:/http:, loopback, private ranges, credentials
- Raise hand (viewer, `GuestStagePanel`) → host WS push `stage_request_new` → one-tap "Bring on stage" → guest WS push `stage_approved` with the VDO.Ninja guest link. Guest name is the authenticated username, never client-supplied
- WebSocket identity comes from a JWT in `subscribe`; `role:'host'` is granted only if the user owns the stream (`host_verified`). `host_control`, `watch_sync`, room/backstage relays require it. LiveKit token `isHost` is derived server-side (owner of `stream-<id>`)

- Co-stream surfaces: `GuestSpotlight` (WS `guest_spotlight` on approval and again when the guest starts relaying), viewer `CostreamCards` (`GET /stage/:id/costreams`: only guests actively relaying; channel links open in a new tab), Discover "guest channels" badge (`guestChannels` on `/streams/public`), studio header "guest reach". Reach = sum of guest-entered `StreamDestination.followers` (SELF-REPORTED, unverified; label it as such). `channelUrl` is validated https on the platform's domain and only exposed while the guest relays
- Studio: `GuestCrewPanel` (Guests tab; drag or arrows to set stage order via `PUT /stage/:id/order`, mute via `host_control`, remove, latency history from `GET /stage/:id/crew`). Latency is WebSocket ping RTT per guest (connection latency to our server, sampled every 5s, last 30), not media latency
- Green room: `GuestStagePanel` lists the user's saved platforms and states they go live only after approval + opt-in. Phone: owner's StreamView has Watch/Studio `SlidingTabs` with swipe

- Schedule: `GET /streams/schedule` (rooms + expected guests = pending/approved stage requests), `GET /streams/schedule.ics` (iCalendar, 1h events), reschedule via `PATCH /streams/:id {scheduledAt}` (409 once a room has started). `SchedulePanel` (studio Schedule tab, press S): month view with hover/tap preview, pointer-drag a room's dot to another day (keeps time of day), month/year jump, "starting in" chips (pulse in the final hour). `NextRoomStrip` on pre-live Go Live
- Stage order: guests can be pinned (`PUT /stage/:id/pin`, pinned sort first); host tile is first unless `Stream.hostFirst` is turned off (`PUT /streams/:id/host-first`). Viewers see the order in `LineupStrip` (`GET /stage/:id/lineup`)
- `KeyAgeRing`: ADVISORY key age (`User.streamKeyIssuedAt`, `STREAM_KEY_ROTATE_DAYS`, default 90). The publish key does NOT expire; re-minting (`POST /streams/rotate-key`) invalidates the old key immediately. Existing users' age starts at migration time. Studio tab shows an ingest status dot (LIVE green / STARTING amber = no encoder / ERROR red)

### RTMP ingest lifecycle
- nginx `on_publish` / `on_publish_done` hooks call `POST /api/rtmp/*?token=$RTMP_HOOK_TOKEN`; unknown keys are rejected at ingest. Hooks are disabled (403) until `RTMP_HOOK_TOKEN` is set. nginx.conf is a template filled by `entrypoint.sh`
- `startStream` only arms (STARTING); the relay launches when the encoder publishes; LIVE is set on the first ffmpeg progress frame; encoder drop returns to STARTING (OBS may reconnect); relay errors retry 3x then ERROR; boot reconciles stale rows
- Env: `RTMP_HOOK_TOKEN`, `RTMP_INGEST_URL`, `RTMP_HLS_URL`, `RTMP_STAT_URL`, `TRUST_PROXY`, `API_RATE_LIMIT` (default 3000/15min), `AUTH_RATE_LIMIT` (default 50/15min)

### Recording
- Per-guest recording: MediaRecorder 5-min chunks → S3 via multer
- RecordingsPanel: grouped by guest, presigned download URLs
- GuestRecording Prisma model with S3 key index

### HLS playback
- nginx `hls` app (`streaming/nginx-rtmp/nginx.conf`): publish/play only from localhost; serves `/hls/<viewKey>/index.m3u8` on :8080 (route `/hls/` to it in the reverse proxy)
- Backend relay adds an HLS output keyed by `viewKey` when `HLS_RELAY=true` and the stream is public. ffmpeg options are set per output (they used to be set once, so only the first destination got `-c copy`)
- `/stat` and `/control` are localhost-only
- Verified with real nginx + rtmp module + ffmpeg: viewKey URL serves valid HLS, secret key URL 404s, non-local publish denied

### Embed & Overlay
- EmbedPlayer (`/embed/:viewKey`): public WHEP iframe, postMessage API
- AlertOverlay (`/alerts/:viewKey`; resolves viewKey → streamId via `GET /api/embed/:viewKey/info`): OBS browser-source, animated alert queue
  - Alert types: tip (gold), follow (purple), guest_join (green), sub (blue)
  - `broadcastAlert()` triggered from payments (tip) and stage (guest_join)

### Chat
- UnifiedChatPanel: WebSocket-driven, platform badges (YouTube/Twitch/Kick/internal)
- Pinned message banner with host pin/unpin
- Chat source config: YouTube handle, Twitch/Kick channel
- YouTube Live Chat polling: `chat-poller.ts` — polls every 5s when live
- Twitch chat: `twitch-chat.ts` — anonymous read-only IRC (no OAuth), auto-reconnect; parser in `twitch-irc.ts`. Channel names validated against `TWITCH_CHANNEL_RE` before use in IRC commands
- Chat sources are set via `POST /api/chat/:streamId/sources` (validated; empty string clears) and take effect immediately if already live

### Watch Party
- Watch Party slot in GoLive panel: YouTube URL/ID → `type: 'youtube'` tile
- Host play/pause syncs via `watch_sync` WebSocket message to all subscribers
- Standalone WatchParty room page with room customizer

### Monetization
- Stripe Connect Express accounts, 10% platform fee
- Tip persistence with leaderboard
- Paywall system (paywallEnabled, paywallPreviewSeconds)
- TipJar component

### Direct payments & sharing
- Creators save PayPal/Cash App/Venmo/Zelle/Chime handles (`PUT /api/users/me/payment-handles`, validated); public read at `GET /api/users/:username/payment-handles`
- `DirectPayPanel` (viewer, under TipJar) deep-links or copies handles; `PaymentHandlesForm` in Settings → Payments
- `ShareSheet`: native share, else Facebook/X/WhatsApp/Telegram/Snapchat links + copy link. Shares `/embed/:viewKey` (public, no login/app needed)

### Mobile UX
- `xs` breakpoint (380px). Below it, `ResponsiveTabs` collapses pills into an accordion picker; above, scrollable pills. Touch swipe left/right switches tabs (`useSwipeTabs`; ignores inputs, horizontally scrollable areas and mostly-vertical drags). `SwipeTabsMain` swipes between bottom-tab pages (top-level tab routes only)
- `MiniAudioProvider` (in `main.tsx`) owns one `<audio>` + hls.js above the router: viewers tap the headphones button in StreamView to keep listening across pages; `MiniAudioPlayer` bar sits above the bottom tab bar; Media Session API for lock-screen controls
- GoLive control room stacks vertically below `lg`; glass/gradient card styles, 44px touch targets, 16px inputs (no iOS zoom), safe-area insets, `dvh` heights

- Bottom nav: workspace mode has 7 destinations (same RBAC gates as the sidebar). Under 420px it shows 5 slots + a "More" sheet (Team, Settings); wider shows all inline. The bar slides away on scroll-down (`useScrollHide`) and returns on scroll-up/near top/bottom; sets `--tabbar-h` so `MiniAudioPlayer` follows it
- Discover (below `sm`): sticky single-row search + filters button with an active-filter count badge (category, live-only, non-default sort); filters live in a bottom sheet

### Post-stream discussion
- `StreamComment` (migration `20261220_stream_discussion`); routes `/api/discussion/:streamId` (GET public rooms via `optionalAuth`; POST auth, only once status is STOPPED, 5/min per user, username server-derived; DELETE author or `canProduceStream`; PUT `/:commentId/pin` owner/producer, one pinned). Optional `offsetSeconds` anchor clamped to stream length. `DiscussionPanel` shows in StreamView sidebar for ended rooms; signed-out visitors get a sign-in prompt
- NOT built: AI chapters, transcripts, VOD playback seek (anchors are labels only; needs a video vendor)

### Panel UX
- Expand/collapse any tile (host hover button) to a full-width row
- Audio-only room toggle (pre-live and live): camera off, AUDIO badge on tiles

### Analytics
- Dashboard, Analytics, Discover, UserProfile pages
- Real-time viewer count via WebSocket
- BullMQ metrics worker

- Retention: `GET /api/analytics/retention` (own streams, last 90 days; pure helpers in `utils/retention.ts`) + `RetentionPanel` on the Analytics page. Audience-held curve = concurrent-viewer samples (`StreamStats`) as % of peak per decile. "Returning" = signed-in chatters and tippers (stream owner excluded): repeat rate, next-stream return rate, repeat tippers, avg lifetime per tipper (gross). Signed-in viewers are tracked per person via `ViewerSession` (migration `20261221_viewer_sessions`; opened on WS `subscribe` with a valid JWT, closed on unsubscribe/disconnect/re-subscribe, orphans closed at boot; `services/viewer-sessions.ts`). Viewer stats count people with ≥30s watched in a stream (owner excluded): repeat rate, next-stream return, avg watch time/share. Anonymous viewers are never stored per person

- Fan CRM (in-app only): `GET /api/fans` segments signed-in viewers/tippers of the last 180 days (rules in `utils/fans.ts`: at_risk > superfan > regular > new > casual; needs `ViewerSession` data) and `POST /api/fans/notify` sends one 140-char in-app notification per 24h per creator to FOLLOWERS in a chosen segment (consent: non-followers are never messaged). `FansPanel` on the Analytics page. No email/SMS, Discord or GoHighLevel sync: those need a provider and stored contact consent

- Loyalty: `GET /api/users/:username/loyalty` (public) ranks the creator's FOLLOWERS (the consent proxy for appearing publicly) by XP over the last 90 days of public ended streams: 10/stream watched (≥30s), 1/chat message (cap 200), 5 per $1 tipped. Shows streaks and badges (Streak 3/5/10, Regular, Veteran, Supporter); never returns money amounts. Scoring in `utils/loyalty.ts`; `LoyaltyBoard` on the profile page. Computed on read, no migration; not season-based, no emotes/forums

### Live polls
- `Poll` + `PollVote` (migration `20261222_polls`); routes `/api/polls/:streamId`: GET current (public rooms; the open poll, else a pinned closed result), POST start / `/rerun` / `/close` / PUT `/:pollId/pin` (owner or `canProduceStream`), POST `/vote` (signed-in, one vote per poll, changeable while open), GET `/history` (host/producer). One open poll per stream; starting one closes the last and clears the pin. WS `poll_update` carries a full snapshot (counts, winner, newest 8 voters for the avatar stack, no per-voter choices). UI: `PollCard` (viewer), `PollStageBanner` (pinned winner over the video), `PollHostPanel` (StreamView studio + GoLive "Polls" tab; past-poll strip with pin/unpin and re-run)

### Workspace pages
- WorkspaceLayout, WorkspaceSwitcher, RoleGate
- Settings, Onboarding, StreamManager

## Key files

| File | Purpose |
|------|---------|
| `backend/src/websocket.ts` | WS server, all broadcast exports |
| `backend/src/routes/index.ts` | Route registration |
| `backend/src/services/stream-manager.ts` | RTMP relay, start/stop |
| `backend/src/services/chat-poller.ts` | YouTube Live Chat polling |
| `backend/src/utils/encrypt.ts` | AES-256-GCM for stream keys |
| `backend/src/utils/s3.ts` | S3 upload + presigned URLs |
| `frontend/src/pages/GoLive.tsx` | Main live control room |
| `frontend/src/components/ParticipantTile.tsx` | Panel slot renderer |
| `frontend/src/hooks/useWebSocket.ts` | Auto-reconnect WS hook |
| `frontend/src/hooks/useGuestRecorder.ts` | MediaRecorder per guest |
| `frontend/src/hooks/useAudioPro.ts` | Pro audio settings |

## Prisma models (key additions)

- `StageRequest` — guest stage requests with status
- `BackstageSession` — backstage holding sessions
- `StreamDestination` — encrypted RTMP destinations
- `GuestRecording` — S3 chunk metadata
- `ChatMessage` — with userId, avatarUrl, isPinned, platform source
- `Stream` — youtubeHandle, twitchChannel, kickChannel, pinnedChatText

## Environment variables required

```
DATABASE_URL
JWT_SECRET
DESTINATION_KEY_SECRET      # AES-256-GCM key derivation
LIVEKIT_HOST / API_KEY / SECRET
STRIPE_SECRET_KEY / WEBHOOK_SECRET
AWS_ACCESS_KEY_ID / SECRET_ACCESS_KEY / S3_BUCKET
YOUTUBE_API_KEY             # optional — enables Live Chat polling
HLS_RELAY=true              # optional — relay public streams to nginx 'hls' app (deploy the new nginx image first)
```

## Known gaps / not yet wired

- Supabase: some older services still reference it (watchparty route, supabase.ts)
- LiveKit, Stripe, S3 require real keys to test end-to-end
- Real clip rendering is mock — needs a video vendor
- Guests join via the VDO.Ninja link; LiveKit panel video is not wired (no `livekit-client` in the frontend)
- Prisma migrations have no baseline: use `prisma db push` on a fresh DB (`migrate deploy` fails)
- WHEP "backed by LiveKit" is unverified (LiveKit has no generic WHEP endpoint); nginx-rtmp image `tiangolo/nginx-rtmp` build untested here
- Viewer polls / scoreboard poll every 4s (not live push)
- Kick chat ingestion not built (no public API; needs the undocumented chatroom lookup)
- Signed-out visitors can open `/streams/:id` (public rooms) and `/discover` inside `PublicShell`; chat/tips/raise-hand still need login (the chat box shows a "Sign in to join the chat" prompt that returns them to the room after login). `/embed/:viewKey` stays the lightweight public player
- 10-minute video posts not built

## Conventions

- No `any` in new code — use Prisma-generated types
- Route files use `Promise<void>` return type and explicit `return` on `res.json()`
- Frontend components use Tailwind only — no CSS modules
- Toast via `react-hot-toast`
- API calls via `@/utils/api` (axios instance with Bearer token)
- All migrations in `backend/prisma/migrations/<date_name>/migration.sql`
- Commit attribution: follow the trailer lines given by the session (do not hardcode a model name here)
