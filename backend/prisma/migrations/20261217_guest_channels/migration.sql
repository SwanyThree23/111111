-- Guest co-stream cards, reach and stage ordering
ALTER TABLE "StreamDestination" ADD COLUMN IF NOT EXISTS "channelUrl" TEXT;
ALTER TABLE "StreamDestination" ADD COLUMN IF NOT EXISTS "followers" INTEGER;
ALTER TABLE "StageRequest" ADD COLUMN IF NOT EXISTS "position" INTEGER NOT NULL DEFAULT 0;
