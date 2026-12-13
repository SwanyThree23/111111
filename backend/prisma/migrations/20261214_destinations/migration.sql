-- Server-side RTMP relay destinations: keys stored encrypted, never exposed to clients
CREATE TABLE "StreamDestination" (
  "id"           TEXT NOT NULL,
  "userId"       TEXT NOT NULL,
  "label"        TEXT NOT NULL,
  "platform"     TEXT NOT NULL,
  "rtmpBaseUrl"  TEXT NOT NULL,
  "streamKeyEnc" TEXT NOT NULL,
  "isActive"     BOOLEAN NOT NULL DEFAULT true,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "StreamDestination_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "StreamDestination"
  ADD CONSTRAINT "StreamDestination_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "StreamDestination_userId_isActive_idx" ON "StreamDestination"("userId", "isActive");
