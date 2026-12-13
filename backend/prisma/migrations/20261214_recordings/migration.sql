-- CreateTable: GuestRecording
CREATE TABLE "GuestRecording" (
  "id"          TEXT NOT NULL,
  "streamId"    TEXT NOT NULL,
  "guestUserId" TEXT NOT NULL,
  "guestName"   TEXT NOT NULL DEFAULT '',
  "sessionId"   TEXT NOT NULL,
  "chunkIndex"  INTEGER NOT NULL,
  "s3Key"       TEXT NOT NULL,
  "s3Bucket"    TEXT NOT NULL,
  "durationMs"  INTEGER NOT NULL DEFAULT 0,
  "sizeBytes"   INTEGER NOT NULL DEFAULT 0,
  "status"      TEXT NOT NULL DEFAULT 'done',
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GuestRecording_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "GuestRecording" ADD CONSTRAINT "GuestRecording_streamId_fkey"
  FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GuestRecording" ADD CONSTRAINT "GuestRecording_guestUserId_fkey"
  FOREIGN KEY ("guestUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "GuestRecording_streamId_guestUserId_idx" ON "GuestRecording"("streamId", "guestUserId");
CREATE INDEX "GuestRecording_sessionId_idx"             ON "GuestRecording"("sessionId");
