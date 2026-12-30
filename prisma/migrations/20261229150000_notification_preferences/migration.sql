-- CreateEnum
CREATE TYPE "DeliveryKind" AS ENUM ('PLAN_CREATED', 'PLAN_UPDATED', 'PLAN_CANCELLED', 'PLAN_RESPONSE', 'TIME_SUGGESTED', 'IDEA_SAVED', 'COMMENT_ADDED', 'DAY_BEFORE', 'MEMORY_FOLLOW_UP');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'SKIPPED', 'FAILED');

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "membershipId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "emailEnabled" BOOLEAN NOT NULL,
    "newPlans" BOOLEAN NOT NULL,
    "planChanges" BOOLEAN NOT NULL,
    "responses" BOOLEAN NOT NULL,
    "ideas" BOOLEAN NOT NULL,
    "comments" BOOLEAN NOT NULL,
    "dayBefore" BOOLEAN NOT NULL,
    "memoryFollowUps" BOOLEAN NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("membershipId")
);

-- CreateTable
CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "membershipId" TEXT NOT NULL,
    "actorId" TEXT,
    "kind" "DeliveryKind" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotificationDelivery_status_availableAt_idx" ON "NotificationDelivery"("status", "availableAt");

-- CreateIndex
CREATE INDEX "NotificationDelivery_actorId_idx" ON "NotificationDelivery"("actorId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_membershipId_kind_sourceId_revision_key" ON "NotificationDelivery"("membershipId", "kind", "sourceId", "revision");

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
