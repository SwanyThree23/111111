-- Stable per-user publish/view keys. Streams copy their owner's keys.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "streamKey" TEXT,
  ADD COLUMN IF NOT EXISTS "viewKey"   TEXT;

-- Keys are no longer unique per stream; uniqueness lives on User.
DROP INDEX IF EXISTS "Stream_streamKey_key";
DROP INDEX IF EXISTS "Stream_viewKey_key";

-- Seed each user's keys from their most recent stream so existing OBS setups keep working.
UPDATE "User" u
SET "streamKey" = s."streamKey", "viewKey" = s."viewKey"
FROM (
  SELECT DISTINCT ON ("userId") "userId", "streamKey", "viewKey"
  FROM "Stream"
  ORDER BY "userId", "createdAt" DESC
) s
WHERE s."userId" = u."id" AND u."streamKey" IS NULL;

-- Point all of a user's streams at the user's keys.
UPDATE "Stream" st
SET "streamKey" = u."streamKey", "viewKey" = u."viewKey"
FROM "User" u
WHERE st."userId" = u."id" AND u."streamKey" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "Stream_streamKey_idx" ON "Stream"("streamKey");
CREATE INDEX IF NOT EXISTS "Stream_viewKey_idx"   ON "Stream"("viewKey");
CREATE UNIQUE INDEX IF NOT EXISTS "User_streamKey_key" ON "User"("streamKey");
CREATE UNIQUE INDEX IF NOT EXISTS "User_viewKey_key"   ON "User"("viewKey");
