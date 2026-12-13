-- Add chat source fields and pinned text to Stream
ALTER TABLE "Stream"
  ADD COLUMN IF NOT EXISTS "youtubeHandle"  TEXT,
  ADD COLUMN IF NOT EXISTS "twitchChannel"  TEXT,
  ADD COLUMN IF NOT EXISTS "kickChannel"    TEXT,
  ADD COLUMN IF NOT EXISTS "pinnedChatText" TEXT;

-- Add user identity and pin fields to ChatMessage
ALTER TABLE "ChatMessage"
  ADD COLUMN IF NOT EXISTS "userId"    TEXT,
  ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "isPinned"  BOOLEAN NOT NULL DEFAULT FALSE;

-- Index for fast pin lookup and timeline queries per stream
CREATE INDEX IF NOT EXISTS "ChatMessage_streamId_timestamp_idx"
  ON "ChatMessage" ("streamId", "timestamp");
