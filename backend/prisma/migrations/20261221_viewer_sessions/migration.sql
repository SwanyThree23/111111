CREATE TABLE IF NOT EXISTS "ViewerSession" (
  "id" TEXT NOT NULL,
  "streamId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  CONSTRAINT "ViewerSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ViewerSession_streamId_userId_idx" ON "ViewerSession"("streamId", "userId");
CREATE INDEX IF NOT EXISTS "ViewerSession_userId_idx" ON "ViewerSession"("userId");
DO $$ BEGIN
  ALTER TABLE "ViewerSession" ADD CONSTRAINT "ViewerSession_streamId_fkey" FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
