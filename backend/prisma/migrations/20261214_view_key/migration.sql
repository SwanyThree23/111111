-- Public viewer key, separate from the secret publish key (streamKey).
ALTER TABLE "Stream" ADD COLUMN IF NOT EXISTS "viewKey" TEXT;
UPDATE "Stream" SET "viewKey" = md5(random()::text || id || clock_timestamp()::text) WHERE "viewKey" IS NULL;
ALTER TABLE "Stream" ALTER COLUMN "viewKey" SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "Stream_viewKey_key" ON "Stream"("viewKey");
