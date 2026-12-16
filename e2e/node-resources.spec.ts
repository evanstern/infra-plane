// End-to-end check of spec 106 SC3 against the demo stack (fake hypervisor, IP_HEALTH=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo node page shows a Resources tab with a week of history within 2 seconds, and the
// health view lists the demo hypervisor source beside the fake Beszel.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("node resources and hypervisor load (spec 106)", () => {
  test("SC3: the node page lists a Resources tab and shows a week of history within 2 seconds", async ({
    page,
  }) => {
    await signIn(page, "/estate/nodes/node-a");
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    await expect(tabs.getByRole("link", { name: "Resources" })).toBeVisible();
    await tabs.getByRole("link", { name: "Resources" }).click();
    await expect(page).toHaveURL(/\/estate\/nodes\/node-a\/resources$/);
    await expect(page.getByRole("heading", { name: "Allocation" })).toBeVisible();

    const started = Date.now();
    await page.getByRole("button", { name: "Last week" }).click();
    await expect(page.getByRole("button", { name: "Last week" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const name of ["CPU use", "Memory use", "Network throughput"]) {
      await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 2000 });
    }
    expect(Date.now() - started).toBeLessThan(2000);
    await expect(page.getByRole("heading", { name: "Disk throughput" })).toHaveCount(0);
  });

  test("the demo health view reads load from the hypervisor source", async ({ page }) => {
    await signIn(page, "/estate/reports/health");
    // The sources line is folded to one line; open it to see each source.
    const sources = page.getByTestId("health-sources");
    await sources.getByText(/from \d+ sources?/).click();
    await expect(sources).toContainText("demo-hypervisor");
  });
});
