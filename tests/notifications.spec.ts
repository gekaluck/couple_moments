import nextServer from "next/server";
import { expect, test, type Page } from "playwright/test";
import { makeUser, registerUser, registerWithSpace } from "./helpers/auth";
import { TEST_DATABASE_URL } from "./test-db";

async function openSettings(page: Page, spaceId: string) {
  await page.goto(`/spaces/${spaceId}/settings`);
  await page.getByText("Notifications", { exact: true }).click();
}

test("notification switches persist per person and space, with no calendar connection", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 320, height: 710 });
  const { spaceId } = await registerWithSpace(page, "choices");
  const toggle = (name: string) => page.getByRole("switch", { name, exact: true });
  const save = async (name: string) => {
    const previous = await toggle(name).isChecked();
    await toggle(name).click();
    await expect(page.getByText("Preferences saved", { exact: true })).toBeVisible();
    await expect(toggle(name)).toBeChecked({ checked: !previous });
    await expect(toggle("Email me")).toBeEnabled();
  };
  await openSettings(page, spaceId);
  await expect(toggle("Comments")).not.toBeChecked();
  await expect(toggle("New ideas")).toBeChecked();
  await save("New ideas");
  await save("Day-before reminders");
  await save("New ideas");
  await save("Comments");
  await save("Email me");
  await expect(toggle("New ideas")).toBeDisabled();
  await openSettings(page, spaceId);
  await expect(toggle("Email me")).not.toBeChecked();
  await expect(toggle("Comments")).toBeChecked();
  await expect(toggle("Day-before reminders")).toBeChecked();
  await page.setViewportSize({ width: 1280, height: 900 });
  await save("Email me");
  await expect(toggle("Comments")).toBeEnabled();
  const second = await page.request.post("/api/couple-spaces", { data: { name: "Other" } });
  expect(second.ok()).toBeTruthy();
  await openSettings(page, (await second.json()).space.id);
  await expect(toggle("Comments")).not.toBeChecked();
  await openSettings(page, spaceId);
  await expect(toggle("Comments")).toBeChecked();

  const { inviteCode } = await (await page.request.get(`/api/couple-spaces/${spaceId}/invite`)).json();
  await page.context().clearCookies();
  await registerUser(page, makeUser("partner"));
  const join = await page.request.post("/api/couple-spaces/join", { data: { inviteCode } });
  expect(join.ok()).toBeTruthy();
  await openSettings(page, spaceId);
  await expect(toggle("Comments")).not.toBeChecked();
  await expect(toggle("Day-before reminders")).not.toBeChecked();
});

test("a failed save restores the switch and offers another attempt", async ({ page }) => {
  const { spaceId } = await registerWithSpace(page, "save-error");
  await openSettings(page, spaceId);
  const ideas = page.getByRole("switch", { name: "New ideas" });
  await page.route("**/settings", route => route.request().method() === "POST"
    ? route.fulfill({ status: 500, body: "Save unavailable" })
    : route.continue());
  await ideas.click();
  await expect(page.getByText(/Couldn’t save/)).toBeVisible();
  await expect(ideas).toBeChecked();
  await page.unroute("**/settings");
  await ideas.click();
  await expect(page.getByText("Preferences saved")).toBeVisible();
  await expect(ideas).not.toBeChecked();
});

test("email records respect membership, preferences, deduplication, retries and worker leases", async () => {
  // Keep the domain test independent of any developer DATABASE_URL.
  if (!/test/i.test(new URL(TEST_DATABASE_URL).pathname)) throw new Error("Test database required");
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const { prisma } = await import("../src/lib/prisma");
  const { updatePreference } = await import("../src/lib/notifications/preferences");
  const { queueEmails, claimNextEmail, finishEmail } = await import("../src/lib/notifications/delivery");
  const makeMember = (prefix: string) => ({
    user: { create: { email: makeUser(prefix).email, passwordHash: "test-only" } },
  });
  const space = await prisma.coupleSpace.create({
    data: {
      inviteCode: crypto.randomUUID(),
      memberships: { create: [makeMember("sender"), makeMember("recipient")] },
    },
    include: { memberships: true },
  });
  const [actor, partner] = space.memberships;
  const spaceId = space.id;
  const sourceId = crypto.randomUUID();
  const now = new Date("2010-01-01T00:00:00Z");
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const change = {
    spaceId, sourceId, actorUserId: actor.userId, kind: "PLAN_UPDATED" as const,
    revision: "1", availableAt: now,
  };
  const deliveries = prisma.notificationDelivery;
  try {
    await expect(updatePreference("outsider", spaceId, "comments", true)).rejects.toThrow();
    await expect(queueEmails({ ...change, actorUserId: "outsider" })).rejects.toThrow();
    await expect(queueEmails({ ...change, actorUserId: undefined })).rejects.toThrow();
    expect(await queueEmails({ ...change, kind: "COMMENT_ADDED" })).toBe(0);
    const inserted = await Promise.all([queueEmails(change), queueEmails(change)]);
    expect(inserted.sort()).toEqual([0, 1]);
    const entry = await deliveries.findFirstOrThrow({ where: { sourceId } });
    expect(entry.membershipId).toBe(partner.id);
    const claims = await Promise.all([claimNextEmail(now), claimNextEmail(now)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const first = claims.find(Boolean)!;
    expect(first.userId).toBe(partner.userId);
    expect(await finishEmail(first, "retry", now)).toBe(true);
    expect(await claimNextEmail(now)).toBeNull();
    const second = (await claimNextEmail(later(1)))!;
    const reclaimed = (await claimNextEmail(later(7)))!;
    expect(reclaimed.attempts).toBe(3);
    expect(await finishEmail(second, "sent", later(7))).toBe(false);
    expect(await finishEmail(reclaimed, "retry", later(7))).toBe(true);
    expect(await deliveries.findUnique({ where: { id: entry.id } })).toMatchObject({ status: "FAILED" });

    expect(await queueEmails({ ...change, revision: "2" })).toBe(1);
    await updatePreference(partner.userId, spaceId, "emailEnabled", false);
    expect(await claimNextEmail(now)).toBeNull();
    expect(await deliveries.count({ where: { sourceId, status: "SKIPPED" } })).toBe(1);
    expect(await queueEmails({ ...change, revision: "3" })).toBe(0);
    await updatePreference(partner.userId, spaceId, "emailEnabled", true);
    expect(await queueEmails({ ...change, revision: "4" })).toBe(1);
    const success = (await claimNextEmail(now))!;
    expect(await finishEmail(success, "sent", now)).toBe(true);
    expect(await finishEmail(success, "sent", now)).toBe(false);
    expect(await queueEmails({ ...change, revision: "4" })).toBe(0);
    await updatePreference(actor.userId, spaceId, "dayBefore", true);
    expect(await queueEmails({
      spaceId, sourceId, kind: "DAY_BEFORE", revision: "4", availableAt: later(10),
    })).toBe(1);
    expect(await claimNextEmail(now)).toBeNull();
    const reminder = (await claimNextEmail(later(10)))!;
    expect(reminder.userId).toBe(actor.userId);
    expect(await finishEmail(reminder, "sent", later(10))).toBe(true);
    await prisma.coupleSpace.update({ where: { id: spaceId }, data: { isDemo: true } });
    expect(await queueEmails({ ...change, revision: "5" })).toBe(0);
    await expect(updatePreference(actor.userId, spaceId, "ideas", true)).rejects.toThrow();
  } finally {
    await prisma.membership.deleteMany({ where: { coupleSpaceId: spaceId } });
    await prisma.coupleSpace.delete({ where: { id: spaceId } });
    await prisma.user.deleteMany({ where: { id: { in: space.memberships.map(member => member.userId) } } });
  }
  expect(await deliveries.count({ where: { sourceId } })).toBe(0);
  expect(await prisma.notificationPreference.count({ where: { membershipId: partner.id } })).toBe(0);
});

test("email links preserve the private destination through login and open preferences", async ({ page }) => {
  const { spaceId, user } = await registerWithSpace(page, "deep-link");
  const created = await page.request.post(`/api/couple-spaces/${spaceId}/ideas`, { data: { title: "A day trip" } });
  const { idea } = await created.json();
  const path = `/spaces/${spaceId}/ideas/${idea.id}#idea-comments`;
  await page.context().clearCookies();
  await page.goto("/open?to=" + encodeURIComponent(path));
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.fill('input[name="email"]', user.email);
  await page.fill('input[name="password"]', user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(url => url.pathname + url.hash === path);
  await expect(page.locator("#idea-comments")).toBeVisible();
  await page.goto("/open?to=" + encodeURIComponent(`/spaces/${spaceId}/settings#notifications`));
  await expect(page.getByRole("switch", { name: "Email me" })).toBeVisible();
  expect((await page.request.get("/open?to=//other.invalid")).status()).toBe(400);
  expect((await page.request.get("/api/notifications/dispatch")).status()).toBe(401);
});

// In the same spec as the lease tests so two workers never drain one another's queue.
test("partner actions send once, retry safely, and support logged-out unsubscribe", async ({ page }) => {
  if (!/test/i.test(new URL(TEST_DATABASE_URL).pathname)) throw new Error("Test database required");
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const { prisma } = await import("../src/lib/prisma");
  const { createIdeaForSpace, createIdeaComment } = await import("../src/lib/ideas");
  const { createEventForSpace, updateEvent, deleteEvent, createEventComment, toggleEventReaction } = await import("../src/lib/events");
  const { notifyPlanCreated } = await import("../src/lib/notifications/notify");
  const { dispatchPartnerEmails } = await import("../src/lib/notifications/dispatch");
  const { updatePreference, getPreferences } = await import("../src/lib/notifications/preferences");
  const { GET, POST } = await import("../src/app/unsubscribe/route");
  const savedEnv = { ...process.env };
  const originalAfter = nextServer.after;
  const callbacks: (() => Promise<unknown> | unknown)[] = [];
  const original = globalThis.fetch;
  const member = (name: string) => ({
    user: { create: { name, email: crypto.randomUUID() + "@example.invalid", passwordHash: "test-only" } },
  });
  const space = await prisma.coupleSpace.create({
    data: { timeZone: "America/Chicago", inviteCode: crypto.randomUUID(), memberships: { create: [member("Sam"), member("Alex")] } },
    include: { memberships: { include: { user: true } } },
  });
  const [a, b] = space.memberships;
  const spaceId = space.id;
  const deliveries = prisma.notificationDelivery;
  const mail: {
    key: string; to: string; html: string; text: string; headers: Record<string, string>;
    attachments?: { content: string; content_type: string; filename: string }[];
  }[] = [];
  function attachment(index: number, method: "REQUEST" | "CANCEL") {
    const files = mail.at(index)?.attachments;
    expect(files).toHaveLength(1);
    const file = files![0];
    expect(file.content_type).toContain("method=" + method);
    expect(file.filename).toMatch(/\.ics$/);
    return Buffer.from(file.content, "base64").toString("utf8").replaceAll("\r\n ", "");
  }
  let status = 200;
  try {
    // Intercept in this test process only. The Next.js web server stays disabled.
    nextServer.after = task => {
      if (typeof task === "function") callbacks.push(task);
    };
    globalThis.fetch = async (_, init) => {
      mail.push({ key: new Headers(init?.headers).get("Idempotency-Key"), ...JSON.parse(String(init?.body)) });
      return new Response(null, { status });
    };
    Object.assign(process.env, {
      PARTNER_EMAILS_ENABLED: "true", VERCEL_ENV: "production", RESEND_API_KEY: crypto.randomUUID(),
      RESEND_FROM_EMAIL: "no-reply@example.invalid", CRON_SECRET: crypto.randomUUID(),
      NOTIFICATION_UNSUBSCRIBE_SECRET: crypto.randomUUID(), NEXT_PUBLIC_APP_URL: "https://duet.invalid",
    });
    const idea = await createIdeaForSpace(spaceId, a.userId, { title: "Jazz in the park", tags: [], description: "Bring a blanket" });
    expect(callbacks).toHaveLength(1);
    expect(mail).toHaveLength(0);
    await callbacks.shift()!();
    expect(mail).toHaveLength(1);
    expect(mail[0].to).toBe(b.user.email);
    expect(mail[0].text).toContain(encodeURIComponent(`/spaces/${spaceId}/ideas/${idea.id}`));
    expect(mail[0].html).toContain("Bring a blanket");
    expect(mail[0].attachments).toBeUndefined();
    await page.setViewportSize({ width: 360, height: 760 });
    await page.setContent(mail[0].html);
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(360);
    if (process.env.CAPTURE_SCREENS) await page.screenshot({ path: ".screenshots/partner-idea.png" });
    await createIdeaComment(idea.id, b.userId, "Yes");
    expect((await dispatchPartnerEmails()).sent).toBe(0);

    const event = await createEventForSpace(spaceId, b.userId, {
      title: idea.title, linkedIdeaId: idea.id, dateTimeStart: new Date(Date.now() + 86400000), tags: [],
      addToGoogleCalendar: true, placeName: "Riverside",
    });
    for (const result of [{ success: true }, { success: false, code: "TRANSIENT_ERROR" }]) {
      const google = await createEventForSpace(spaceId, a.userId, {
        title: "Google plan", dateTimeStart: event.dateTimeStart, tags: [], addToGoogleCalendar: true,
      });
      await notifyPlanCreated(google, result);
      await updateEvent(google.id, a.userId, { title: "Moved" });
      await deleteEvent(google.id, a.userId);
    }
    expect((await dispatchPartnerEmails()).sent).toBe(0);
    await notifyPlanCreated(event, { success: false, code: "NOT_CONNECTED" });
    await notifyPlanCreated(event, { success: false, code: "NOT_CONNECTED" });
    status = 429;
    expect((await dispatchPartnerEmails()).retry).toBe(1);
    expect(mail[1].to).toBe(a.user.email);
    expect(mail[1].text).toContain(encodeURIComponent("/events/" + event.id));
    status = 200;
    await deliveries.update({ where: { id: mail[1].key }, data: { availableAt: new Date(0) } });
    expect((await dispatchPartnerEmails()).sent).toBe(1);
    expect(mail[2]).toEqual(mail[1]);
    const uid = "UID:" + event.id + "@duet.app";
    const initial = attachment(2, "REQUEST");
    expect(initial).toContain(uid);
    expect(initial).toContain("SEQUENCE:0");
    expect(initial).toContain("LOCATION:Riverside");
    expect(initial).toContain("mailto:" + a.user.email);
    expect(mail[2].text).toContain("Reply in Duet");
    await page.setContent(mail[2].html);
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(360);
    if (process.env.CAPTURE_SCREENS) await page.screenshot({ path: ".screenshots/partner-invitation.png" });
    await updatePreference(b.userId, spaceId, "comments", true);
    await createEventComment(event.id, a.userId, "How about Friday?", { timeSuggestion: true });
    expect((await dispatchPartnerEmails()).sent).toBe(1);
    expect(mail[3].text).toContain("How about Friday?");
    expect(mail[3].to).toBe(b.user.email);
    expect(mail[3].attachments).toBeUndefined();
    await createEventComment(event.id, a.userId, "A regular comment");
    await toggleEventReaction(event.id, a.userId, "✅");
    expect((await dispatchPartnerEmails()).sent).toBe(2);
    await updateEvent(event.id, b.userId, { title: event.title });
    expect((await dispatchPartnerEmails()).sent).toBe(0);
    const notesOnly = await updateEvent(event.id, b.userId, { description: "Details" });
    expect(notesOnly.icsSequence).toBe(0);
    expect((await dispatchPartnerEmails()).sent).toBe(1);
    expect(mail.at(-1)?.attachments).toBeUndefined();
    await updateEvent(event.id, b.userId, { title: "First edit" });
    await updateEvent(event.id, b.userId, { title: "Second edit" });
    expect(await dispatchPartnerEmails()).toMatchObject({ sent: 1, skipped: 1 });
    expect(mail.at(-1)?.text).toContain("Second edit");
    expect(attachment(-1, "REQUEST")).toContain(uid);
    expect(attachment(-1, "REQUEST")).toContain("SEQUENCE:2");
    const moved = await updateEvent(event.id, b.userId, {
      dateTimeStart: new Date(Date.now() + 3 * 86400000), timeIsSet: false, placeName: "Garden",
    });
    expect(moved.timeZone).toBe("America/Chicago");
    expect((await dispatchPartnerEmails()).sent).toBe(1);
    const changed = attachment(-1, "REQUEST");
    expect(changed).toContain("DTSTART;VALUE=DATE:");
    expect(changed).toContain("SEQUENCE:3");
    expect(changed).toContain("LOCATION:Garden");
    await deleteEvent(event.id, b.userId);
    expect((await dispatchPartnerEmails()).sent).toBe(1);
    expect(mail.at(-1)?.text).toContain(encodeURIComponent("/spaces/" + spaceId + "/calendar"));

    const cancel = attachment(-1, "CANCEL");
    expect(cancel).toContain(uid);
    expect(cancel).toContain("STATUS:CANCELLED");
    expect(cancel).toContain("SEQUENCE:4");
    expect(cancel).toContain(changed.match(/DTSTART;VALUE=DATE:\d+/)![0]);
    expect(cancel).not.toContain("Garden");
    expect((await deliveries.findUniqueOrThrow({ where: { id: mail.at(-1)!.key } })).cancellation).toBeNull();
    if (process.env.CAPTURE_SCREENS) {
      await page.setContent(mail.at(-1)!.html);
      await page.screenshot({ path: ".screenshots/partner-cancellation.png" });
    }

    await checkGoogleInvitations(spaceId, a.userId, b.userId, b.user.email);
    expect(await dispatchPartnerEmails()).toMatchObject({ sent: 0, skipped: 0 });
    const ordinary = await createEventForSpace(spaceId, a.userId, {
      title: "No calendar connected", dateTimeStart: event.dateTimeStart, tags: [],
    });
    await notifyPlanCreated(ordinary);
    expect((await dispatchPartnerEmails()).sent).toBe(1);
    expect(attachment(-1, "REQUEST")).toContain("mailto:" + b.user.email);
    await updatePreference(b.userId, spaceId, "planChanges", false);
    await deleteEvent(ordinary.id, a.userId);
    expect((await dispatchPartnerEmails()).sent).toBe(0);

    const url = mail[0].headers["List-Unsubscribe"].slice(1, -1);
    const post = (link: string, body: string) => POST(new Request(link, { method: "POST", body: new URLSearchParams(body) }));
    const confirmation = GET(new Request(url));
    expect(confirmation.status).toBe(200);
    await page.setContent(await confirmation.text());
    await expect(page.getByRole("button", { name: "Unsubscribe" })).toBeVisible();
    if (process.env.CAPTURE_SCREENS) await page.screenshot({ path: ".screenshots/partner-unsubscribe.png" });
    expect((await post(url + "x", "confirm=yes")).status).toBe(400);
    expect((await post(url, "other=yes")).status).toBe(400);
    expect((await getPreferences(b.userId, spaceId)).emailEnabled).toBe(true);
    await createIdeaForSpace(spaceId, a.userId, { title: "Pending", tags: [] });
    expect((await post(url, "List-Unsubscribe=One-Click")).status).toBe(200);
    expect(await getPreferences(b.userId, spaceId)).toMatchObject({ emailEnabled: false, comments: true });
    expect((await post(url, "confirm=yes")).status).toBe(200);
    expect((await getPreferences(a.userId, spaceId)).emailEnabled).toBe(true);
    expect((await dispatchPartnerEmails()).sent).toBe(0);
    expect(await deliveries.count({ where: { membershipId: b.id, status: "SKIPPED" } })).toBe(1);
  } finally {
    nextServer.after = originalAfter;
    globalThis.fetch = original;
    process.env = savedEnv;
    const where = { coupleSpaceId: spaceId };
    await prisma.reaction.deleteMany({ where: { userId: { in: [a.userId, b.userId] } } });
    await prisma.note.deleteMany({ where });
    await prisma.changeLogEntry.deleteMany({ where });
    await prisma.event.deleteMany({ where });
    await prisma.idea.deleteMany({ where });
    await prisma.membership.deleteMany({ where });
    await prisma.coupleSpace.delete({ where: { id: spaceId } });
    await prisma.user.deleteMany({ where: { id: { in: [a.userId, b.userId] } } });
  }
});

// Exercise the Google path with only the organizer connected. The test worker
// intercepts the SDK before any calendar operation can reach the network.
async function checkGoogleInvitations(spaceId: string, organizer: string, guest: string, email: string) {
  const { prisma } = await import("../src/lib/prisma");
  const { google } = await import("googleapis");
  const { encryptToken } = await import("../src/lib/integrations/encryption");
  const { announcePlan } = await import("../src/lib/notifications/announce-plan");
  const { createEventForSpace, updateEvent, deleteEvent } = await import("../src/lib/events");
  const { updateGoogleCalendarEvent, getGoogleEventDeleteContext, cancelGoogleCalendarEvent } =
    await import("../src/lib/integrations/google/events");
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
  const account = await prisma.externalAccount.create({ data: {
    userId: organizer, provider: "GOOGLE", providerAccountId: crypto.randomUUID(),
    accessToken: encryptToken(crypto.randomUUID()), tokenExpiresAt: new Date(Date.now() + 3600000),
    calendars: { create: { primary: true, summary: "Test", calendarId: "primary" } },
  } });
  const original = google.calendar;
  type Insert = { requestBody: { id: string }; sendUpdates: string };
  const inserts: Insert[] = [];
  const patches: unknown[] = [];
  const cancellations: unknown[] = [];
  const reads: string[] = [];
  try {
    Object.assign(google, { calendar: () => ({ events: {
      async insert(params: Insert) {
        inserts.push(params);
        // Google created the event, but its response was lost. A repeat conflicts.
        throw Object.assign(new Error("Simulated response"), { response: { status: inserts.length === 1 ? 503 : 409 } });
      },
      async get({ eventId }: { eventId: string }) {
        reads.push(eventId);
        return { data: { ...inserts[0].requestBody, attendees: [{ email, responseStatus: "accepted" }] } };
      },
      async patch(params: unknown) { patches.push(params); return { data: {} }; },
      async delete(params: unknown) { cancellations.push(params); },
    } }) });
    const plan = await createEventForSpace(spaceId, organizer, {
      title: "Dinner", dateTimeStart: new Date("2032-07-05T00:00:00Z"), tags: [], addToGoogleCalendar: true,
    });
    const sync = await announcePlan(plan);
    expect(sync?.success).toBe(true);
    const id = sync!.externalEventId!;
    expect(inserts).toHaveLength(2);
    expect(inserts[0]).toEqual(inserts[1]);
    expect(inserts[0]).toMatchObject({ sendUpdates: "all", requestBody: {
      id, attendees: [{ email }], start: { timeZone: "America/Chicago", dateTime: "2032-07-05T00:00:00.000Z" },
    } });
    const moved = await updateEvent(plan.id, guest, { dateTimeStart: new Date("2032-07-05T01:00:00Z") });
    expect((await updateGoogleCalendarEvent(plan.id, moved)).success).toBe(true);
    expect(reads).toEqual([id, id]);
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ eventId: id, sendUpdates: "all", requestBody: {
      start: { timeZone: "America/Chicago", dateTime: "2032-07-05T01:00:00.000Z" },
    } });
    expect(patches[0]).not.toHaveProperty("requestBody.attendees");
    const context = await getGoogleEventDeleteContext(plan.id);
    await deleteEvent(plan.id, organizer);
    expect((await cancelGoogleCalendarEvent(context)).success).toBe(true);
    expect(cancellations).toEqual([{ calendarId: "primary", eventId: id, sendUpdates: "all" }]);
    expect(await prisma.notificationDelivery.count({ where: { sourceId: plan.id } })).toBe(0);
  } finally {
    google.calendar = original;
    await prisma.externalAccount.delete({ where: { id: account.id } });
  }
}
