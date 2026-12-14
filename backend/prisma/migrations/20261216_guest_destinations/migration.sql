-- Guest Destinations: host opt-in per stream, guest consent per stage request
ALTER TABLE "Stream" ADD COLUMN IF NOT EXISTS "allowGuestDestinations" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StageRequest" ADD COLUMN IF NOT EXISTS "relayEnabled" BOOLEAN NOT NULL DEFAULT false;
