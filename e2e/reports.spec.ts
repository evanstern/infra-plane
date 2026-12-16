// End-to-end walk of the weekly digest (specs/054-weekly-digest, SC2), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// Write now from Automation > Reports, see the sections on the report page, then open the same report
// again from its Timeline row. The demo's fake model may or may not write overviews, so the walk
// checks the sections and the facts structure and leaves the overview text alone. CI only.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: "Automation", level: 1 })).toBeVisible();
}

const SECTIONS = ["Changed", "Failed", "Drifted", "Unverified", "Health"];

test.describe("weekly digest", () => {
  test("Write now opens the report; the Timeline row opens it again", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await signIn(page, "/agents#reports");

    // The Reports tab holds the section and has a Write now button.
    const reports = page.getByRole("region", { name: "Reports", exact: true });
    await expect(reports.getByRole("heading", { name: "Reports", level: 2 })).toBeVisible();
    await reports.getByRole("button", { name: "Write now" }).click();

    // It opens the new report: a title, the period and the five sections.
    await page.waitForURL(/\/agents\/reports\/[^/]+$/);
    const reportUrl = page.url();
    await expect(page.getByRole("heading", { name: "Weekly digest", level: 1 })).toBeVisible();
    await expect(page.locator("[data-slot=report-period]")).toContainText(" to ");
    for (const title of SECTIONS) {
      await expect(
        page.getByRole("heading", { name: new RegExp(`^${title}`), level: 2 }),
      ).toBeVisible();
    }
    await expect(page.locator("[data-slot=report-section]")).toHaveCount(SECTIONS.length);

    // The Reports list now shows it, newest first.
    await page.goto("/agents#reports");
    const list = page.getByRole("list", { name: "Reports", exact: true });
    await expect(list.getByRole("listitem").first()).toContainText("Weekly digest");

    // The Timeline carries a "Weekly digest written" row that links the same report.
    await page.goto("/timeline");
    await expect(page.getByRole("heading", { name: "Timeline", level: 1 })).toBeVisible();
    const row = page.locator("[data-slot=timeline-row][data-kind='report.written']").first();
    await expect(row).toContainText("Weekly digest written");
    await row.getByRole("link", { name: /^Open: Weekly digest written/ }).click();
    await page.waitForURL(/\/agents\/reports\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Weekly digest", level: 1 })).toBeVisible();
    expect(page.url()).toBe(reportUrl);
  });
});
