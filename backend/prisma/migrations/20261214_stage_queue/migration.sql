-- Stage queue: guest request → pending → host approve/reject → live slot
CREATE TYPE "StageRequestStatus" AS ENUM ('pending', 'approved', 'rejected', 'left');

CREATE TABLE "StageRequest" (
  "id"          TEXT NOT NULL,
  "streamId"    TEXT NOT NULL,
  "userId"      TEXT,
  "guestName"   TEXT NOT NULL,
  "status"      "StageRequestStatus" NOT NULL DEFAULT 'pending',
  "slotId"      TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt"  TIMESTAMP(3),

  CONSTRAINT "StageRequest_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "StageRequest"
  ADD CONSTRAINT "StageRequest_streamId_fkey"
  FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StageRequest"
  ADD CONSTRAINT "StageRequest_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "StageRequest_streamId_status_idx" ON "StageRequest"("streamId", "status");
