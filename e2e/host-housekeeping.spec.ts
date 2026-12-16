// End-to-end walk of specs/110-host-housekeeping (user stories 1, 2 and 3), against the demo stack
// with IP_HOUSEKEEPING=fake, IP_HEALTH=fake and IP_HYPERVISOR=fake:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally (it needs the demo stack). The fake hypervisor node `node-a` has three
// pending updates (one security), a healthy SSD, an SSD at 85 percent wearout (past the default
// threshold of 80) and its own firewall off. A refresh of the update list adds one package.
import { expect, type Page, test } from "@playwright/test";

const NODE = "/estate/nodes/node-a";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("hypervisor host housekeeping", () => {
  test("the Overview lists the pending updates, the disks and the firewall", async ({ page }) => {
    await signIn(page, NODE);
    const panel = page.getByRole("region", { name: "Housekeeping" });
    await expect(panel.getByText("Pending updates (3, 1 security)")).toBeVisible();
    await expect(panel.getByRole("cell", { name: "libssl3" })).toBeVisible();
    const worn = panel.locator('[data-disk="/dev/sdb"]');
    await expect(worn).toContainText("85% used");
    await expect(worn.locator('[data-state="degraded"]')).toBeVisible();
    await expect(panel.locator('[data-disk="/dev/sda"] [data-state="up"]')).toBeVisible();
    await expect(
      panel.getByText("Node", { exact: true }).locator("xpath=following-sibling::dd[1]"),
    ).toHaveText("off");
  });

  test("the node's Health tab shows the wearout check failing", async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page, NODE);
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("link", { name: "Health" })
      .click();
    await expect(page).toHaveURL(`${NODE}/health`);
    // The housekeeping source is read on the health interval; each retry reloads.
    await expect(async () => {
      await page.reload();
      await expect(page.getByText(/\/dev\/sdb has used 85% of its rated life/).first()).toBeVisible(
        { timeout: 3_000 },
      );
    }).toPass({ timeout: 150_000 });
  });

  test("Refresh update list is a plan: approve, apply, and the list gains a package", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await signIn(page, NODE);
    await page.getByRole("button", { name: "Refresh update list" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByText("nothing is installed").first()).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    await page.goto(NODE);
    const panel = page.getByRole("region", { name: "Housekeeping" });
    await expect(panel.getByText("Pending updates (4, 1 security)")).toBeVisible();
    await expect(panel.getByRole("cell", { name: "fake-refreshed" })).toBeVisible();
  });
});
