CREATE TABLE IF NOT EXISTS "StreamComment" (
  "id" TEXT NOT NULL,
  "streamId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "offsetSeconds" INTEGER,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StreamComment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StreamComment_streamId_createdAt_idx" ON "StreamComment"("streamId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "StreamComment" ADD CONSTRAINT "StreamComment_streamId_fkey" FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
