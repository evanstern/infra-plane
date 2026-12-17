// End-to-end walk of specs/050-snapshot-guard (user stories 1 and 2), against the demo stack: the
// fake hypervisor seeds no snapshots, so each test takes its own through a plan first.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

async function approve(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
}

async function applyInBrowser(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("outcome: succeeded")).toBeVisible();
}

async function takeSnapshot(page: Page, name: string): Promise<void> {
  await page.goto("/estate/vms/9003/snapshots");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Take snapshot" }).click();
  await page.waitForURL(/\/plans\/[^/]+$/);
  await approve(page);
  await applyInBrowser(page);
}

test.describe("snapshot delete and the safety step", () => {
  test("delete a snapshot through its plan: approve, apply, and the row is gone", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const snap = `e2e-del-${Date.now()}`;
    await signIn(page);
    await takeSnapshot(page, snap);

    await page.goto("/estate/vms/9003/snapshots");
    const mine = page.getByRole("region", { name: "Snapshots", exact: true });
    await expect(mine.getByRole("cell", { name: snap, exact: true })).toBeVisible();
    await page.getByRole("button", { name: `Delete ${snap}` }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Destructive action" })).toBeVisible();
    await expect(page.getByText(snap).first()).toBeVisible();
    await page.getByRole("checkbox", { name: new RegExp(snap) }).check();
    await approve(page);
    await applyInBrowser(page);

    await page.goto("/estate/vms/9003/snapshots");
    await expect(page.getByRole("cell", { name: snap, exact: true })).toHaveCount(0);
  });

  test("a rollback plan shows the safety snapshot step first", async ({ page }) => {
    const snap = `e2e-guard-${Date.now()}`;
    await signIn(page);
    await takeSnapshot(page, snap);

    await page.goto("/estate/vms/9003/snapshots");
    await page.getByRole("button", { name: `Roll back to ${snap}` }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    const steps = page.getByRole("list", { name: "Steps" });
    const rows = steps.getByRole("listitem");
    await expect(rows.nth(0)).toContainText("Take a snapshot");
    await expect(rows.nth(1)).toContainText("Roll the VM back to the snapshot");
    // A step opens in place to its parameters.
    await rows.nth(0).getByRole("button").click();
    await expect(
      rows
        .nth(0)
        .getByText(/ip-safety-[0-9a-f]{8}/)
        .first(),
    ).toBeVisible();
  });
});
