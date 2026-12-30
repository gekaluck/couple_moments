import { calendarAttachment, isUpcoming, readCancellation, whenLabel, type CalendarPlan } from "../ics-invite";
import { sendEmail } from "../email";
import { prisma } from "../prisma";
import { partnerMailConfig } from "./config";
import { claimNextEmail, finishEmail, maxAttempts } from "./delivery";
import { wantsEmail } from "./policy";
import { partnerLink, partnerMessage, type PartnerKind } from "./template";

type Claim = NonNullable<Awaited<ReturnType<typeof claimNextEmail>>>;

type Source = {
  kind: PartnerKind;
  path: string;
  title?: string;
  detail?: string | null;
  calendar?: { method: "CANCEL"; plan: CalendarPlan } |
    { method: "REQUEST"; plan: CalendarPlan; title: string; location: string };
};

async function resolveSource(row: Claim, userId: string): Promise<Source | null> {
  const { sourceId: id, revision, spaceId: coupleSpaceId, kind } = row;
  const home = "/spaces/" + coupleSpaceId + "/calendar";
  const ideaPath = (ideaId: string) => "/spaces/" + coupleSpaceId + "/ideas/" + ideaId;
  const eventPath = (eventId: string) => "/events/" + eventId;

  if (kind === "PLAN_CANCELLED") {
    const deletion = await prisma.changeLogEntry.findFirst({
      where: { id: revision, userId, coupleSpaceId, entityType: "EVENT", entityId: id, changeType: "DELETE" },
      select: { id: true },
    });
    if (!deletion) return null;
    const plan = readCancellation(row.cancellation);
    // Pre-migration deletes have no schedule and still get their plain update.
    if (!plan) return { kind, path: home };
    return { kind, path: home, title: "Cancelled", detail: whenLabel(plan), calendar: { method: "CANCEL", plan } };
  }
  if (kind === "IDEA_SAVED") {
    const idea = await prisma.idea.findFirst({
      where: { id, coupleSpaceId, createdByUserId: userId, status: "NEW" },
      select: { title: true, description: true, createdAt: true },
    });
    if (!idea || idea.createdAt.toISOString() !== revision) return null;
    return { kind, title: idea.title, detail: idea.description, path: ideaPath(id) };
  }
  if (kind === "COMMENT_ADDED" || kind === "TIME_SUGGESTED") {
    const note = await prisma.note.findFirst({
      where: { id, coupleSpaceId, authorUserId: userId },
      select: { parentId: true, kind: true, parentType: true, updatedAt: true, body: true },
    });
    if (!note?.parentId || note.updatedAt.toISOString() !== revision) return null;
    const where = { id: note.parentId, coupleSpaceId };
    if (note.parentType === "IDEA" && note.kind === "IDEA_COMMENT" && kind === "COMMENT_ADDED") {
      const idea = await prisma.idea.findFirst({ where, select: { title: true } });
      return idea && { kind, title: idea.title, path: ideaPath(note.parentId) + "#idea-comments" };
    }
    if (note.parentType !== "EVENT" || note.kind !== "EVENT_COMMENT") return null;
    const plan = await prisma.event.findFirst({ where, select: { title: true, dateTimeStart: true } });
    if (!plan || (kind === "TIME_SUGGESTED" && plan.dateTimeStart < new Date())) return null;
    return { kind, title: plan.title, detail: kind === "TIME_SUGGESTED" ? note.body : null,
      path: eventPath(note.parentId) + "#event-comments" };
  }

  if (kind !== "PLAN_CREATED" && kind !== "PLAN_UPDATED" && kind !== "PLAN_RESPONSE") return null;
  const plan = await prisma.event.findFirst({
    where: { id, coupleSpaceId, type: "PLANNED" },
    select: { title: true, createdByUserId: true, updatedAt: true, icsSequence: true,
      dateTimeStart: true, dateTimeEnd: true, timeIsSet: true, timeZone: true,
      placeName: true, placeAddress: true, googleInvitation: true, externalEventLink: { select: { id: true } } },
  });
  if (!plan || !isUpcoming(plan)) return null;
  if (kind === "PLAN_RESPONSE") {
    const confirmation = await prisma.reaction.findFirst({
      where: { id: revision, userId, targetType: "EVENT", targetId: id, emoji: "✅" },
      select: { id: true },
    });
    if (!confirmation || plan.createdByUserId !== row.userId) return null;
  } else {
    if (plan.externalEventLink || plan.googleInvitation) return null;
    if (kind === "PLAN_CREATED" && userId !== plan.createdByUserId) return null;
    if (revision.startsWith("ics:")) {
      if (revision !== "ics:" + plan.icsSequence) return null;
      const location = [plan.placeName, plan.placeAddress].filter(Boolean).join(", ");
      return { kind, path: eventPath(id), title: plan.title, detail: whenLabel(plan),
        calendar: { method: "REQUEST", plan, title: plan.title, location } };
    }
    if (plan.updatedAt.toISOString() !== revision) return null;
  }
  return { kind, title: plan.title, path: eventPath(id) };
}

async function deliver(row: Claim, config: NonNullable<ReturnType<typeof partnerMailConfig>>) {
  // Stay inside the provider's 24-hour idempotency window, including crash recovery.
  if (!row.actorMembershipId || Date.now() - row.createdAt.getTime() >= 24 * 3600_000) return "skipped";
  const actor = await prisma.membership.findFirst({
    where: { id: row.actorMembershipId, coupleSpaceId: row.spaceId, user: { isDemo: false } },
    select: { alias: true, userId: true, user: { select: { name: true } } },
  });
  if (!actor || actor.userId === row.userId) return "skipped";
  const source = await resolveSource(row, actor.userId);
  if (!source) return "skipped";

  const recipient = await prisma.membership.findFirst({
    where: { id: row.membershipId, coupleSpaceId: row.spaceId, userId: row.userId,
      user: { isDemo: false }, coupleSpace: { isDemo: false } },
    select: { user: { select: { email: true } }, notificationPreference: true },
  });
  if (!recipient || !wantsEmail(row.kind, recipient.notificationPreference)) return "skipped";
  const { calendar, ...content } = source;
  const attachments = calendar ? [calendarAttachment({
    ...(calendar.method === "REQUEST" ? { ...calendar, url: partnerLink(config.origin, source.path) } : calendar),
    id: row.sourceId, stamp: row.createdAt, recipient: recipient.user.email,
    sender: process.env.RESEND_FROM_EMAIL!,
  })] : undefined;
  const message = partnerMessage({
    ...config, ...content, attachment: calendar?.method, spaceId: row.spaceId, membershipId: row.membershipId,
    actor: actor.alias?.trim() || actor.user.name?.trim() || "Your partner",
  });
  const sent = await sendEmail({ ...message, attachments, to: recipient.user.email, idempotencyKey: row.id });
  return sent.success ? "sent" : sent.retryable ? "retry" : "failed";
}

export async function dispatchPartnerEmails() {
  const config = partnerMailConfig();
  const counts = { sent: 0, retry: 0, skipped: 0, failed: 0 };
  if (!config) return counts;

  const deadline = Date.now() + 15_000;
  for (let i = 0; i < 10 && Date.now() < deadline; i++) {
    const row = await claimNextEmail(new Date(), true);
    if (!row) break;
    const outcome = await deliver(row, config).catch(() => "retry" as const);
    if (await finishEmail(row, outcome)) {
      const status = outcome === "retry" && row.attempts >= maxAttempts ? "failed" : outcome;
      counts[status]++;
      if (status === "failed" || status === "retry") console.warn("[partner-mail]", status, row.kind);
    }
  }
  return counts;
}
