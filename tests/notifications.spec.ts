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
