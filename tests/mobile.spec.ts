import { test, expect } from "playwright/test";
import { registerWithSpace } from "./helpers/auth";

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
  await confirm.click();
  await expect(confirm).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(confirm).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Suggest a time" }).click();
  await page.getByLabel("Suggested time").fill("18:30");
  await page.getByRole("button", { name: "Send suggestion" }).click();
  await expect(page.getByText(/How about/).filter({ visible: true }).first()).toBeVisible();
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

test("a quiet home can create another idea and open scheduling", async ({ page }) => {
  test.slow();
  await registerWithSpace(page, "quiet");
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
  await expect(dialog.getByRole("button", { name: "Plan idea" })).toBeVisible();
});
