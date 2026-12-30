ALTER TABLE "CoupleSpace" ADD COLUMN "timeZone" TEXT NOT NULL DEFAULT 'UTC';

-- Existing plans have no recorded time zone. Retain their stored instants.
ALTER TABLE "Event"
    ADD COLUMN "timeZone" TEXT NOT NULL DEFAULT 'UTC',
    ADD COLUMN "icsSequence" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "googleInvitation" BOOLEAN NOT NULL DEFAULT false;

-- Keep Google's ownership even if a linked account is later disconnected.
UPDATE "Event" SET "googleInvitation" = true
WHERE EXISTS (SELECT 1 FROM "ExternalEventLink" WHERE "eventId" = "Event"."id");

ALTER TABLE "NotificationDelivery" ADD COLUMN "cancellation" JSONB;
