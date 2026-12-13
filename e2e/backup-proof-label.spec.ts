// End-to-end walk of specs/102-backup-proof-label, against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// On the VM's Backups tab the source's own check is headed "Source check", and each recent backup
// shows its restore proof: "passed" for the backup that has one, "No proof" for another.
// Runs before backups.spec.ts (alphabetical) and adds no running VM. Set CAPTURE_SCREENS=1 to
// write the screens into specs/102-backup-proof-label/screens/.
import { expect, type Page, test } from "@playwright/test";

const SCREENS = new URL("../specs/102-backup-proof-label/screens/", import.meta.url).pathname;

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

// The Recent backups table: the one with a Source check column.
const recentBackups = (page: Page) =>
  page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Source check" }) });

test.describe("backup rows show their restore proof", () => {
  test.use({ deviceScaleFactor: 2 });

  test("VM Backups tab: Source check header, passed proof on one backup, No proof on another", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.goto("/estate/vms/9001/backups");

    const card = recentBackups(page);
    await expect(card).toBeVisible();
    await expect(card.getByRole("columnheader", { name: "Source check" })).toBeVisible();
    await expect(card.getByRole("columnheader", { name: "Restore proof" })).toBeVisible();
    await expect(card.getByRole("columnheader", { name: "Verification" })).toHaveCount(0);

    const rows = card.locator("tbody tr");
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    // Demo VM 9001 has two seeded backups and no proof yet.
    await expect(rows.nth(0)).toContainText("No proof");
    await expect(rows.nth(1)).toContainText("No proof");

    // Record a passed proof for the backup the form offers first (the newest).
    const form = page.getByRole("form", { name: "Record restore proof" });
    await form.getByLabel("Restored to").fill("scratch-host");
    await form.getByLabel("What you checked").fill("Restored the disk and booted it");
    await form.getByLabel("Passed").check();
    await form.getByRole("button", { name: "Record restore proof" }).click();
    await expect(page.getByLabel("Restore passed").first()).toBeVisible();

    // One backup now reads "passed" in its Restore proof cell; another still reads "No proof".
    await expect(card.locator("tbody tr td:last-child", { hasText: "passed" })).toHaveCount(1);
    await expect(
      card.locator("tbody tr td:last-child", { hasText: "No proof" }).first(),
    ).toBeVisible();
    await expect(rows.nth(0).locator("td").last()).toContainText("passed");
    await expect(rows.nth(1).locator("td").last()).toContainText("No proof");
  });

  for (const scheme of ["light", "dark"] as const) {
    for (const width of [1440, 390]) {
      test(`screen ${width} ${scheme}`, async ({ page }) => {
        test.skip(!process.env.CAPTURE_SCREENS, "screens are captured on request");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await signIn(page);
        await page.goto("/estate/vms/9001/backups");
        const card = recentBackups(page);
        await expect(card).toBeVisible();
        await expect(card.getByRole("columnheader", { name: "Source check" })).toBeVisible();
        await expect(card.locator("tbody tr").first().locator("td").last()).toContainText("passed");
        await card.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SCREENS}backup-proof-${width}-${scheme}.png` });
        if (width < 600) {
          // The table scrolls sideways inside its card on a phone: show the end, where the new columns are.
          await card.evaluate((t) => {
            for (let e: HTMLElement | null = t; e; e = e.parentElement)
              e.scrollLeft = e.scrollWidth;
          });
          await page.screenshot({ path: `${SCREENS}backup-proof-${width}-${scheme}-scrolled.png` });
        }
      });
    }
  }
});
