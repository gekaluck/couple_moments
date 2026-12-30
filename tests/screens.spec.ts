/**
 * Screenshot capture harness (NOT a CI test — see testIgnore in playwright.config).
 *
 * Run:  CAPTURE_SCREENS=1 npx playwright test screens
 * Out:  .screenshots/*.png  (gitignored)
 *
 * Captures every key screen at mobile widths, seeded with realistic demo data,
 * so the design pass has reproducible before/after images. Each capture is
 * defensive: one screen failing does not abort the batch.
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { test, type Page } from "playwright/test";
import { TEST_DATABASE_URL } from "./test-db";
import {
  createSpace,
  makeUser,
  registerUser,
} from "./helpers/auth";

const OUT = ".screenshots";
const MOBILE = { width: 390, height: 844 };
const NARROW = { width: 360, height: 800 };

mkdirSync(OUT, { recursive: true });

async function shoot(page: Page, name: string) {
  try {
    // Let async covers / maps settle so shots are stable.
    await page.waitForTimeout(600);
    // Fold = what's actually on screen (fixed elements like the FAB/tab-bar
    // render correctly). Full = the whole scrollable page for content review.
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
    await page.screenshot({ path: `${OUT}/${name}-full.png`, fullPage: true });
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.log(`  ✗ ${name}: ${String(err)}`);
  }
}

test("capture mobile screens", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize(MOBILE);

  // ---- Auth + first-run (fresh user, no space yet) ----
  const user = makeUser("shot");
  user.name = "Alex";
  await registerUser(page, user);
  await shoot(page, "01-onboarding-default");

  await page.goto("/spaces/onboarding?invite=DEMO42");
  await shoot(page, "02-onboarding-invite");

  // ---- Empty space (before seeding): empty states ----
  await page.goto("/spaces/onboarding");
  const spaceId = await createSpace(page, "Design QA");
  // Tour auto-opens ~500ms after landing — capture it, then dismiss.
  await page.waitForTimeout(900);
  await shoot(page, "03-onboarding-tour");
  await page
    .getByRole("button", { name: "Skip tour" })
    .click({ timeout: 5_000 })
    .catch(() => {});

  await page.goto(`/spaces/${spaceId}/calendar`);
  await shoot(page, "04-calendar-empty");
  await page.goto(`/spaces/${spaceId}/memories`);
  await shoot(page, "05-memories-empty");
  await page.goto(`/spaces/${spaceId}/activity`);
  await shoot(page, "06-activity-empty");
  await page.goto(`/spaces/${spaceId}/settings`);
  await shoot(page, "06b-settings-solo");

  // ---- Seed realistic data ----
  execSync(`npx tsx scripts/seed-demo.ts ${spaceId} --reset`, {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });

  // ---- Seeded screens ----
  await page.goto(`/spaces/${spaceId}/calendar`);
  await page
    .getByRole("button", { name: "Skip tour" })
    .click({ timeout: 3_000 })
    .catch(() => {});
  await shoot(page, "07-calendar-month");

  // Open a day with a plan to capture the focused detail state.
  await page
    .locator('button[data-has-plan="true"]')
    .first()
    .click({ timeout: 3_000 })
    .catch(() => {});
  await shoot(page, "08-calendar-day-detail");

  await page.getByRole("button", { name: "Open month" }).click();
  await shoot(page, "08b-calendar-sheet");
  await page.getByRole("button", { name: "Back to week" }).click();

  // Event detail (first agenda event link).
  const eventHref = await page
    .locator('a[href*="/events/"]')
    .first()
    .getAttribute("href")
    .catch(() => null);
  if (eventHref) {
    await page.goto(eventHref);
    await shoot(page, "09-event-detail");
  }

  // Idea detail (first ideas-rail link).
  await page.goto(`/spaces/${spaceId}/calendar`);
  const ideaHref = await page
    .locator('a[href*="/ideas/"]')
    .first()
    .getAttribute("href")
    .catch(() => null);
  if (ideaHref) {
    await page.goto(ideaHref);
    await shoot(page, "10-idea-detail");
  }

  await page.goto(`/spaces/${spaceId}/memories`);
  await shoot(page, "11-memories-list");
  await page.getByRole("button", { name: "Search memories" }).click();
  await shoot(page, "11b-memories-search");
  await page.getByRole("link", { name: /^Open / }).first().click();
  await page.waitForURL(/\/events\//);
  await shoot(page, "11c-memory-detail");
  await page.goto(`/spaces/${spaceId}/activity`);
  await shoot(page, "12-activity-list");
  await page.goto(`/spaces/${spaceId}/settings`);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByText("Invite partner", { exact: true }).click();
  await page.getByRole("button", { name: "Copy invite link" }).click();
  await page.getByRole("button", { name: "Invite link copied" }).waitFor();
  const invite = await page.evaluate(() => navigator.clipboard.readText());
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/logged-out|login/);
  await registerUser(page, { ...makeUser("partner"), name: "Sam" });
  await page.goto(invite);
  await page.getByRole("button", { name: "Join space" }).click();
  await page.waitForURL(`**/spaces/${spaceId}/calendar*`);
  await page.goto(`/spaces/${spaceId}/settings`);
  await shoot(page, "13-settings");

  // ---- Narrow (360px) re-shots of the densest screens ----
  await page.setViewportSize(NARROW);
  await page.goto(`/spaces/${spaceId}/calendar`);
  await page
    .getByRole("button", { name: "Skip tour" })
    .click({ timeout: 3_000 })
    .catch(() => {});
  await shoot(page, "14-calendar-month-360");
  await page.goto(`/spaces/${spaceId}/memories`);
  await shoot(page, "15-memories-list-360");
  await page.goto(`/spaces/${spaceId}/settings`);
  await shoot(page, "16-settings-360");
  const notifications = page.getByText("Notifications", { exact: true });
  await notifications.click();
  await notifications.evaluate(node => node.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, -120));
  await shoot(page, "16b-notifications-360");
  await notifications.click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shoot(page, "17-settings-desktop");
  await notifications.click();
  await notifications.evaluate(node => node.scrollIntoView({ block: "start" }));
  await shoot(page, "17b-notifications-desktop");
  if (eventHref) {
    await page.goto(eventHref);
    await shoot(page, "18-plan-desktop");
  }
  if (ideaHref) {
    await page.goto(ideaHref);
    await shoot(page, "19-idea-desktop");
  }
  await page.goto(`/spaces/${spaceId}/activity`);
  await shoot(page, "20-activity-desktop");
});
