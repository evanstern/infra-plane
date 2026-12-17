// End-to-end walk of specs/102-backup-proof-label, against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// On the VM's Backups tab (spec 157) the backups are one list: a backup that has a restore proof is
// marked "restore proved", and opened it names the source's own check and shows the proof; another
// opens to "No restore proved from this backup".
// Runs before backups.spec.ts (alphabetical) and adds no running VM. Set CAPTURE_SCREENS=1 to
// write the screens into specs/102-backup-proof-label/screens/.
import { expect, type Page, test } from "@playwright/test";

const SCREENS = new URL("../specs/102-backup-proof-label/screens/", import.meta.url).pathname;

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

// The list of backups, newest first.
const backupList = (page: Page) => page.getByRole("list", { name: "Backups, newest first" });

test.describe("backup rows show their restore proof", () => {
  test.use({ deviceScaleFactor: 2 });

  test("VM Backups tab: a proved backup is marked, another says no restore was proved from it", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.goto("/estate/vms/9001/backups");

    const list = backupList(page);
    await expect(list).toBeVisible();
    const rows = list.locator("[data-slot=backup-item]");
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    // Demo VM 9001 has two seeded backups and no proof yet.
    await expect(list.locator("[data-slot=proof-mark]")).toHaveCount(0);
    await rows.nth(1).locator("summary").click();
    await expect(rows.nth(1)).toContainText("No restore proved from this backup");
    await expect(rows.nth(1)).toContainText("The store's check");

    // Record a passed proof for the backup the form offers first (the newest).
    await page.getByText("Record a restore you did by hand").click();
    const form = page.getByRole("form", { name: "Record restore proof" });
    await form.getByLabel("Restored to").fill("scratch-host");
    await form.getByLabel("What you checked").fill("Restored the disk and booted it");
    await form.getByLabel("Passed").check();
    await form.getByRole("button", { name: "Record restore proof" }).click();

    // One backup now reads "restore proved"; another still has no proof.
    await expect(list.locator("[data-slot=proof-mark]")).toHaveCount(1);
    await expect(rows.nth(0).locator("[data-slot=proof-mark]")).toHaveText("restore proved");
    await expect(rows.nth(1).locator("[data-slot=proof-mark]")).toHaveCount(0);
    await rows.nth(0).locator("summary").click();
    await expect(rows.nth(0).getByLabel("Restore passed")).toBeVisible();
  });

  for (const scheme of ["light", "dark"] as const) {
    for (const width of [1440, 390]) {
      test(`screen ${width} ${scheme}`, async ({ page }) => {
        test.skip(!process.env.CAPTURE_SCREENS, "screens are captured on request");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await signIn(page);
        await page.goto("/estate/vms/9001/backups");
        const list = backupList(page);
        await expect(list).toBeVisible();
        await expect(list.locator("[data-slot=proof-mark]").first()).toHaveText("restore proved");
        await list.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SCREENS}backup-proof-${width}-${scheme}.png` });
      });
    }
  }
});
