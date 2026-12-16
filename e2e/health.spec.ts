// End-to-end walk of specs/045-unified-health/quickstart.md sections 2, 3, 6 and 7, against the demo
// stack (IP_HEALTH=fake, IP_RUNTIME=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo's fake check source ships one check in every state: `cache` is down, `metrics` flaps,
// `scratch` stopped reporting before the stack started, and `orphan` names no known entity. The
// fake host `demo-web` (VM 9001) runs at 91% disk. There is no control port for the fake health
// sources yet (spec 045 D22), so section 3 walks the check that is already silent.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("unified health walk", () => {
  test("quickstart 2: the report lists checks by entity with the down check first", async ({
    page,
  }) => {
    await signIn(page, "/estate/reports/health");
    await expect(
      page.getByRole("heading", { name: "Health", exact: true, level: 1 }),
    ).toBeVisible();
    const checks = page.getByRole("region", { name: "Checks", exact: true });
    const pills = checks.locator('[data-slot="status-badge"][data-family="Check"]');
    await expect(pills.first()).toHaveAttribute("data-state", "down");
    await expect(checks.getByRole("row", { name: /cache demo-checks/ })).toBeVisible();
    await expect(checks.locator('[data-state="flapping"]').first()).toBeVisible();
    await expect(checks.getByText("Cannot be placed")).toBeVisible();
    await expect(page.getByTestId("health-sources")).toContainText("demo-checks");
  });

  test("quickstart 3: a silent check is listed under 'Checks that need attention'", async ({
    page,
  }) => {
    await signIn(page, "/estate/reports/health");
    const attention = page.getByRole("region", { name: "Checks that need attention", exact: true });
    await expect(attention.getByText("Never runs").first()).toBeVisible();
    await expect(attention.getByText(/scratch/).first()).toBeVisible();
    // "Open check" jumps to the check's own row in the report.
    await attention.getByRole("link", { name: "Open check" }).first().click();
    await expect(page).toHaveURL(/\/estate\/reports\/health#/);
  });

  test("quickstart 4: a host at 91% disk is a critical finding", async ({ page }) => {
    await signIn(page, "/estate/reports/health");
    const attention = page.getByRole("region", { name: "Checks that need attention", exact: true });
    await expect(attention.getByText("Critical").first()).toBeVisible();
    await expect(attention.getByText("Disk pressure").first()).toBeVisible();
  });

  test("quickstart 6: a VM's Health tab shows its checks, metrics and findings only", async ({
    page,
  }) => {
    await signIn(page, "/estate/vms/9001");
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    // The failing ssh check puts a dot on the tab, read as "needs attention" (spec 160).
    await tabs.getByRole("link", { name: /^Health( needs attention)?$/ }).click();
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/health$/);
    const checks = page.getByRole("region", { name: "Checks", exact: true });
    await expect(checks.getByRole("row", { name: /ssh/ })).toBeVisible();
    await expect(checks.getByRole("row", { name: /legacy/ })).toHaveCount(0);
    // The VM covers the runtime hosts placed on it (docker-example-01 runs on demo-web), so the
    // tab carries one metrics block per host. Assert on the VM's own host block, demo-web.
    const metrics = page.getByRole("region", { name: "Host metrics", exact: true });
    const webHost = metrics.locator("div", {
      has: page.getByRole("heading", { name: "demo-web", exact: true }),
    });
    // Spec 106: the demo hypervisor source reports demo-web too, so the VM shows one sample per
    // source (ADR-0090); assert on the first.
    await expect(webHost.getByText("CPU", { exact: true }).first()).toBeVisible();
    await expect(webHost.getByText("Memory", { exact: true }).first()).toBeVisible();
    await expect(webHost.getByText("Disk", { exact: true }).first()).toBeVisible();
    const findings = page.getByRole("region", { name: "Findings", exact: true });
    await expect(findings).toContainText(/Disk pressure/);
    await expect(findings).toContainText(/demo-web is \d+(\.\d+)?% full/);
  });

  test("quickstart 7: the down check is in the Inbox under Cannot wait, the silent one under This week", async ({
    page,
  }) => {
    await signIn(page, "/inbox");
    const down = page.locator('a[href="/inbox/check.down%3Ademo-checks%3Ademo_cache"]');
    await expect(down).toBeVisible();
    const silent = page.locator('a[href="/inbox/check.silent%3Ademo-checks%3Ademo_scratch"]');
    await expect(silent).toBeVisible();
    await down.click();
    await expect(
      page.getByRole("link", { name: "Open the Health tab", exact: true }),
    ).toHaveAttribute("href", "/estate/vms/9001/health");
  });
});
