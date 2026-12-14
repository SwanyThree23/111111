-- Backstage room: guests wait privately before host moves them on-stage
CREATE TABLE "BackstageSession" (
  "id"        TEXT NOT NULL,
  "streamId"  TEXT NOT NULL,
  "userId"    TEXT,
  "guestName" TEXT NOT NULL,
  "status"    TEXT NOT NULL DEFAULT 'waiting',
  "joinedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt"    TIMESTAMP(3),

  CONSTRAINT "BackstageSession_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "BackstageSession"
  ADD CONSTRAINT "BackstageSession_streamId_fkey"
  FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BackstageSession"
  ADD CONSTRAINT "BackstageSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "BackstageSession_streamId_status_idx" ON "BackstageSession"("streamId", "status");
