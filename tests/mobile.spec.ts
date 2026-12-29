import { test, expect } from "playwright/test";
import { dismissOnboardingTour, makeUser, registerUser, registerWithSpace } from "./helpers/auth";

test.use({ viewport: { width: 360, height: 800 } });

test("mobile home opens a month, crosses years and adds on the selected day", async ({ page }) => {
  test.slow();
  const { spaceId } = await registerWithSpace(page, "week");
  await page.goto(`/spaces/${spaceId}/calendar?month=2030-12`);
  await expect(page.getByRole("heading", { name: "What’s ahead" })).toBeVisible();
  await page.getByRole("button", { name: "Open month" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Next month" }).click();
  await expect(sheet.getByRole("heading", { name: "January 2031" })).toBeVisible();
  await sheet.getByRole("button", { name: "January 2, 2031" }).click();
  await sheet.getByRole("button", { name: "Back to week" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("link", { name: "Add event" }).click();
  await expect(page.locator('input[name="date"]:visible')).toHaveValue("2031-01-02");
});

test("mobile quick replies and memory actions work in a space without Google", async ({ page }) => {
  test.slow();
  const { spaceId } = await registerWithSpace(page, "replies");
  // Keep the demo provisioning quota available to the demo isolation tests.
  for (const offset of [-10, -3, 3]) {
    const result = await page.request.post(`/api/couple-spaces/${spaceId}/events`, {
      data: {
        title: offset > 0 ? "Lake walk" : "Market visit " + Math.abs(offset),
        dateTimeStart: new Date(Date.now() + offset * 86400000).toISOString(),
      },
    });
    expect(result.ok()).toBeTruthy();
  }
  await page.goto(`/spaces/${spaceId}/calendar`);
  const confirm = page.getByRole("button", { name: "I’m in" });
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Suggest/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit plan" })).toBeVisible();
  const { inviteCode } = await (await page.request.get(`/api/couple-spaces/${spaceId}/invite`)).json();
  await page.context().clearCookies();
  await registerUser(page, makeUser("guest"));
  const joined = await page.request.post("/api/couple-spaces/join", { data: { inviteCode } });
  expect(joined.ok()).toBeTruthy();
  await page.goto(`/spaces/${spaceId}/calendar`);
  await dismissOnboardingTour(page);
  await confirm.click();
  await expect(confirm).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(confirm).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Suggest another time" }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  const dialog = page.getByRole("dialog");
  const fields = dialog.locator("input");
  await expect(dialog.getByRole("button", { name: "Send suggestion" })).toBeVisible();
  await expect(fields).toHaveCount(2);
  await expect.poll(() => fields.evaluateAll(inputs => inputs.every(input => {
    const rect = input.getBoundingClientRect();
    const form = input.closest("form")!.getBoundingClientRect();
    return rect.left >= form.left && rect.right <= form.right && rect.right <= window.innerWidth - 20;
  }))).toBe(true);
  if (process.env.CAPTURE_SCREENS) {
    await dialog.evaluate(async el => {
      await Promise.allSettled(el.getAnimations({ subtree: true }).map(animation => animation.finished));
    });
    await page.screenshot({ path: ".screenshots/suggest-320.png" });
  }
  await page.getByLabel("Suggested time").fill("18:30");
  await page.getByRole("button", { name: "Send suggestion" }).click();
  await expect(page.getByText(/How about/).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Open Lake walk", exact: true }).first().click();
  await expect(confirm).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Suggest another time" })).toBeVisible();
  await expect(page.locator("#event-comments")).toContainText("How about");
  await page.goto(`/spaces/${spaceId}/activity`);
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search activity" }).fill("Lake walk");
  await expect(page.getByRole("article").filter({ hasText: "How about" })).toHaveCount(1);
  await page.getByRole("link", { name: "Memories", exact: true }).click();
  await page.getByRole("button", { name: "Favorite memory" }).click();
  await expect(page.getByRole("button", { name: "Favorite memory" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Search memories" }).click();
  await page.getByRole("searchbox").fill("no memory matches this");
  await expect(page.getByRole("link", { name: "Do this again" })).toHaveCount(0);
  await page.getByRole("searchbox").clear();
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Open / })).toHaveCount(1);
  await page.getByRole("button", { name: "Search memories" }).click();
  await page.getByRole("link", { name: "Add a note" }).click();
  await expect(page.locator("textarea:visible").first()).toBeFocused();
  await page.getByRole("link", { name: "Do this again" }).click();
  await expect(page.locator('input[name="title"]:visible')).toHaveValue("Market visit 3");
});

test("a quiet home can create an idea and schedule it with the time open", async ({ page }) => {
  test.slow();
  const { spaceId } = await registerWithSpace(page, "quiet");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Save an idea" }).click();
  await dialog.locator('input[name="title"]').fill("Picnic by the lake");
  await dialog.getByRole("button", { name: "Create idea" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Picnic by the lake" })).toBeVisible();
  await page.getByRole("button", { name: "Create new item" }).click();
  await page.getByRole("link", { name: "Idea", exact: true }).click();
  await expect(dialog.getByText("New idea")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Pick a day" }).click();
  await dialog.locator('[name="date"]').fill(new Date(Date.now() + 86400000 * 4).toISOString().slice(0, 10));
  await dialog.locator('[name="time"]').fill("");
  await dialog.getByRole("button", { name: "Plan idea" }).click();
  await page.waitForURL(/\/events\//);
  await expect(page.getByRole("link", { name: "Set time" })).toBeVisible();
  await page.goto(`/spaces/${spaceId}/calendar`);
  await expect(page.getByRole("button", { name: /I’m in|Suggest/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Set time" }).click();
  await expect(dialog.getByLabel("Start time")).toHaveValue("");
});

test("featured ideas wrap in both directions and a scheduled idea belongs to its planner", async ({ page }) => {
  test.slow();
  const { spaceId } = await registerWithSpace(page, "ideas");
  for (const title of ["Pottery", "Sushi"]) {
    const res = await page.request.post(`/api/couple-spaces/${spaceId}/ideas`, { data: { title } });
    expect(res.ok()).toBeTruthy();
  }
  const home = `/spaces/${spaceId}/calendar`;
  await page.goto(home);
  const feature = page.locator("article h2").first();
  const first = await feature.innerText();
  const next = page.getByRole("button", { name: "Next idea" });
  await expect(next).toBeVisible();
  if (process.env.CAPTURE_SCREENS) await page.screenshot({ path: ".screenshots/browse-ideas.png" });
  await next.click();
  await expect(feature).not.toHaveText(first);
  await page.getByRole("button", { name: "Previous idea" }).click();
  await expect(feature).toHaveText(first);
  await next.click();
  await next.click();
  await expect(feature).toHaveText(first);
  await page.getByRole("link", { name: "Pick a day" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('[name="date"]').fill(new Date(Date.now() + 86400000 * 4).toISOString().slice(0, 10));
  await dialog.getByRole("button", { name: "Plan idea" }).click();
  await page.waitForURL(/\/events\//);
  await expect(page.getByRole("link", { name: "Edit plan" })).toBeVisible();
  await expect(page.getByRole("button", { name: /I’m in|Suggest/ })).toHaveCount(0);
  await page.goto(home);
  await expect(page.getByRole("link", { name: "View plan" })).toBeVisible();
  await expect(page.getByRole("button", { name: /I’m in|Suggest/ })).toHaveCount(0);
});
