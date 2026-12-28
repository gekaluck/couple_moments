import { expect, test } from "playwright/test";
import { login, makeUser, registerUser, registerWithSpace } from "./helpers/auth";

test.use({ viewport: { width: 360, height: 800 } });

test("mobile Settings saves both preferences and keeps closed panels out of tab order", async ({ page }) => {
  const { spaceId } = await registerWithSpace(page, "prefs");
  await page.goto(`/spaces/${spaceId}/settings`);
  const connect = page.getByRole("link", { name: "Connect Google Calendar" });
  await expect(connect).toBeInViewport();
  await page.locator("summary").filter({ hasText: "Invite partner" }).focus();
  await page.keyboard.press("Tab");
  await expect(connect).toBeFocused();

  const week = page.getByRole("combobox", { name: "Week starts on" });
  const time = page.getByRole("combobox", { name: "Time format" });
  await week.selectOption("monday");
  await time.selectOption("12h");
  await expect.poll(async () => Object.fromEntries(
    (await page.context().cookies()).map(({ name, value }) => [name, value]),
  )).toMatchObject({ cm_calendar_week_start: "monday", cm_calendar_time_format: "12h" });
  await page.reload();
  await expect(week).toHaveValue("monday");
  await expect(time).toHaveValue("12h");
  await page.getByText("Help & feedback").click();
  await page.getByText("Replay introduction").click();
  await expect(page.getByText("Welcome to Duet")).toBeVisible();
  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("joining hides invitations and logging out on mobile preserves membership", async ({ page, context }) => {
  test.slow();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { spaceId } = await registerWithSpace(page, "Alex");
  const settings = `/spaces/${spaceId}/settings`;
  await page.goto(settings);
  await page.getByText("Invite partner", { exact: true }).click();
  await page.getByRole("button", { name: "Copy invite link" }).click();
  await expect(page.getByRole("button", { name: "Invite link copied" })).toBeVisible();
  const invite = await page.evaluate(() => navigator.clipboard.readText());
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/logged-out|login/);
  const partner = makeUser("Sam");
  await registerUser(page, partner);
  await page.goto(invite);
  await page.getByRole("button", { name: "Join space" }).click();
  await page.waitForURL(`**/spaces/${spaceId}/calendar*`);
  await page.goto(settings);
  await expect(page.getByText("You and Test Alex", { exact: true })).toBeVisible();
  await expect(page.getByText("Share with partner")).toHaveCount(0);
  await page.getByText("Space access", { exact: true }).click();
  await expect(page.getByRole("button", { name: /Stop sharing/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Leave this space/ }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/logged-out|login/);
  await login(page, partner.email, partner.password);
  await page.waitForURL(/\/spaces\//);
  await page.goto(settings);
  await expect(page.getByText("You and Test Alex", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/calendar/);
});

test("Done returns to Memories and profile changes reach the shared header", async ({ page }) => {
  const { spaceId } = await registerWithSpace(page, "profile");
  await page.getByRole("link", { name: "Memories", exact: true }).click();
  await expect(page).toHaveURL(`/spaces/${spaceId}/memories`);
  await expect(page.getByRole("heading", { name: "Memories", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(`/spaces/${spaceId}/settings`);
  await page.getByText("Your profile", { exact: true }).click();
  await page.getByLabel("Alias").fill("Robin");
  await page.getByLabel("Initials").fill("RB");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.locator("summary").filter({ hasText: "Your profile" })).toContainText("Robin");
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/memories$/);
  await expect(page.getByRole("link", { name: "Settings" })).toContainText("RB");
});

test("calendar management distinguishes linked, revoked and unavailable accounts", async ({ page }) => {
  const { spaceId } = await registerWithSpace(page, "linked");
  let revoked = false;
  let selected = true;
  await page.route("**/api/integrations/google/calendars", route => route.fulfill({
    json: {
      account: { email: "alex@example.invalid", isRevoked: revoked },
      calendars: [{ id: "1", calendarId: "work", summary: "Work", selected }],
      syncState: { lastSyncedAt: "2026-12-20T18:00:00Z", lastSyncError: null },
    },
  }));
  await page.route("**/api/integrations/google/calendars/toggle", route => {
    selected = route.request().postDataJSON().selected;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(`/spaces/${spaceId}/settings`);
  await page.getByText("Connected", { exact: true }).click();
  await expect(page.getByText("alex@example.invalid")).toBeVisible();
  await page.getByRole("checkbox", { name: "Work" }).uncheck();
  await expect(page.getByText("Choose calendars to share busy times.", { exact: true })).toBeVisible();
  await page.route("**/api/integrations/google/calendars/toggle", route =>
    route.fulfill({ status: 500, json: { error: "Could not save calendar" } }));
  await page.getByRole("checkbox", { name: "Work" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not save calendar" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Work" })).not.toBeChecked();
  await page.getByRole("button", { name: "Disconnect Google Calendar" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  revoked = true;
  await page.reload();
  await page.getByText("Reconnect", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Reconnect Google Calendar" })).toHaveAttribute("href", "/api/integrations/google/start");
  await page.route("**/api/integrations/google/calendars", route => route.fulfill({ status: 500 }));
  await page.reload();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Google Calendar" })).toHaveCount(0);
});

test("desktop checklist shortcut reveals the checklist inside Help", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await registerWithSpace(page, "checklist");
  await page.getByRole("link", { name: "Open checklist" }).click();
  await expect(page.getByText("Beta Tester Checklist")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(1);
});
