import { type DeliveryKind, type NotificationDelivery, Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { isScheduled, wantsEmail } from "./policy";

// Internal only. Producers pass a stable source and change ID across retries.
// A calendar invitation already handled by Google must not be enqueued.
type Change = {
  spaceId: string;
  kind: DeliveryKind;
  sourceId: string;
  revision: string;
  actorUserId?: string;
  availableAt?: Date;
  cancellation?: Prisma.InputJsonObject;
};

export async function queueEmails(change: Change) {
  const { spaceId, kind, sourceId, revision, actorUserId, availableAt } = change;
  if (!sourceId || !revision || isScheduled(kind) !== (actorUserId === undefined)) {
    throw new Error("Invalid notification change");
  }

  const members = await prisma.membership.findMany({
    where: { coupleSpaceId: spaceId, coupleSpace: { isDemo: false }, user: { isDemo: false } },
    select: { id: true, userId: true, notificationPreference: true },
  });
  if (!members.length) return 0;
  const actor = members.find(member => member.userId === actorUserId);
  if (!actor && actorUserId !== undefined) throw new Error("Invalid notification actor");

  const data = members
    .filter(member => member.id !== actor?.id && wantsEmail(kind, member.notificationPreference))
    .map(member => ({
      membershipId: member.id, actorId: actor?.id, kind, sourceId, revision, availableAt,
      cancellation: change.cancellation,
    }));
  if (!data.length) return 0;
  const result = await prisma.notificationDelivery.createMany({ data, skipDuplicates: true });
  return result.count;
}

export const maxAttempts = 3;
const leaseMs = 5 * 60_000;

type Claim = Pick<NotificationDelivery, "id" | "attempts">;

// Delivery providers should also use the row ID as their idempotency key.
// Expired leases allow recovery if a worker stops before recording the outcome.
export async function claimNextEmail(now = new Date(), partnerOnly = false) {
  // Consume muted and expired rows as well as races with other workers.
  // An empty queue is the only reason to stop looking for work.
  let result;
  do {
    result = await tryClaim(now, partnerOnly);
  } while (result === undefined);
  return result;
}

async function tryClaim(now: Date, partnerOnly: boolean) {
  const due: Prisma.NotificationDeliveryWhereInput = {
    status: { in: ["PENDING", "PROCESSING"] },
    availableAt: { lte: now },
    ...(partnerOnly && { actorId: { not: null } }),
  };
  return prisma.$transaction(async tx => {
    const row = await tx.notificationDelivery.findFirst({
      where: due,
      orderBy: [{ availableAt: "asc" }, { id: "asc" }],
      include: {
        recipient: {
          select: {
            userId: true, coupleSpaceId: true, user: { select: { isDemo: true } },
            coupleSpace: { select: { isDemo: true } }, notificationPreference: true,
          },
        },
      },
    });
    if (!row) return null;

    const { recipient, kind, attempts, id } = row;
    const muted = recipient.user.isDemo || recipient.coupleSpace.isDemo ||
      !wantsEmail(kind, recipient.notificationPreference);
    const where = { ...due, id, attempts };
    if (muted || attempts >= maxAttempts) {
      await tx.notificationDelivery.updateMany({ where, data: { status: muted ? "SKIPPED" : "FAILED", cancellation: Prisma.DbNull } });
      return undefined;
    }

    // Only one worker can claim this attempt, even if two read the same row.
    const claimed = await tx.notificationDelivery.updateMany({
      where,
      data: { status: "PROCESSING", attempts: { increment: 1 }, availableAt: new Date(now.getTime() + leaseMs) },
    });
    if (!claimed.count) return undefined;
    return {
      id, kind, attempts: attempts + 1, sourceId: row.sourceId, revision: row.revision,
      membershipId: row.membershipId, createdAt: row.createdAt, cancellation: row.cancellation,
      userId: recipient.userId, spaceId: recipient.coupleSpaceId, actorMembershipId: row.actorId,
    };
  });
}

export async function finishEmail(claim: Claim, result: "sent" | "retry" | "failed" | "skipped", now = new Date()) {
  const { id, attempts } = claim;
  const retry = result === "retry" && attempts < maxAttempts;
  const updated = await prisma.notificationDelivery.updateMany({
    where: { id, attempts, status: "PROCESSING" },
    data: {
      status: result === "sent" ? "SENT" : result === "skipped" ? "SKIPPED" : retry ? "PENDING" : "FAILED",
      cancellation: retry ? undefined : Prisma.DbNull,
      sentAt: result === "sent" ? now : null,
      availableAt: retry ? new Date(now.getTime() + 60_000 * 2 ** (attempts - 1)) : now,
    },
  });
  return updated.count === 1;
}
