// End-to-end walk of specs/074-routes-and-dns/quickstart.md sections 1 to 4, against the demo
// stack (IP_NETWORK=fake, IP_CATALOG=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake proxy `edge` (mapped to the proxy service) shows one changed, one missing, one extra and
// one in-sync route; the fake DNS server `lan` (mapped to the dns service) shows one missing, one
// in-sync and one unmanaged record. Nothing is written to a real proxy or DNS server. The walk
// changes the fakes: it runs once per fresh stack.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

/** Approves the plan on the page, applies it, and waits for it to be final. */
async function approveAndApply(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
}

const routesTable = (page: Page) => page.getByRole("table", { name: "Routes of edge" });
const recordsTable = (page: Page) => page.getByRole("table", { name: "DNS records of lan" });
const row = (table: ReturnType<typeof routesTable>, name: string) =>
  table.getByRole("row", { name: new RegExp(`^${name.replace(/\./g, "\\.")}`) });

test.describe
  .serial("proxy routes and DNS records walk", () => {
    test("quickstart 1: the Routes and DNS records tabs show the seeded differences", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await signIn(page, "/estate/services/proxy/routes");
      await expect(routesTable(page)).toBeVisible();
      await expect(row(routesTable(page), "shop").locator('[data-state="changed"]')).toBeVisible();
      await expect(row(routesTable(page), "wiki").locator('[data-state="missing"]')).toBeVisible();
      await expect(row(routesTable(page), "legacy").locator('[data-state="extra"]')).toBeVisible();
      await expect(row(routesTable(page), "docs").locator('[data-state="in-sync"]')).toBeVisible();

      await page.goto("/estate/services/dns/dns-records");
      await expect(recordsTable(page)).toBeVisible();
      await expect(
        row(recordsTable(page), "wiki.example.internal").locator('[data-state="missing"]'),
      ).toBeVisible();
      await expect(
        row(recordsTable(page), "printer.example.internal").locator('[data-state="unmanaged"]'),
      ).toBeVisible();
      await expect(
        row(recordsTable(page), "shop.example.internal").locator('[data-state="in-sync"]'),
      ).toBeVisible();
    });

    test("quickstart 2: Plan sync on Routes shows the per-file diff", async ({ page }) => {
      test.setTimeout(90_000);
      await signIn(page, "/estate/services/proxy/routes");
      const plan = page.getByRole("button", { name: "Plan sync of edge" });
      await expect(plan).toContainText("makes a plan");
      await plan.click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await expect(page.getByLabel("Plan status: pending")).toBeVisible();
      await page.getByRole("tab", { name: "Exactly what will run" }).click();
      const diff = page.getByRole("region", { name: "Route diff", exact: true });
      await expect(diff).toContainText("fake-wiki.yml");
      await expect(diff).toContainText("fake-legacy.yml");
      await expect(diff).toContainText("http://192.0.2.20:8080");
    });

    test("quickstart 3: apply as the operator leaves every route in sync and records network.synced", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, "/estate/services/proxy/routes");
      await page.getByRole("button", { name: "Plan sync of edge" }).click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await approveAndApply(page);

      await page.goto("/estate/services/proxy/routes");
      await expect(routesTable(page)).toBeVisible();
      for (const name of ["shop", "wiki", "docs"]) {
        await expect(row(routesTable(page), name).locator('[data-state="in-sync"]')).toBeVisible();
      }
      await expect(page.locator('[data-state="changed"], [data-state="extra"]')).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Plan sync of edge" })).toBeDisabled();

      await page.goto("/timeline");
      await expect(page.getByText("Routes of edge synced")).toBeVisible();
    });

    test("quickstart 4: DNS records sync the same way and leave the unmanaged record alone", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, "/estate/services/dns/dns-records");
      await page.getByRole("button", { name: "Plan sync of lan" }).click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await page.getByRole("tab", { name: "Exactly what will run" }).click();
      const table = page.getByRole("region", { name: "DNS records", exact: true });
      await expect(table).toContainText("wiki.example.internal");
      await expect(table).not.toContainText("printer.example.internal");
      await approveAndApply(page);

      await page.goto("/estate/services/dns/dns-records");
      await expect(
        row(recordsTable(page), "wiki.example.internal").locator('[data-state="in-sync"]'),
      ).toBeVisible();
      await expect(
        row(recordsTable(page), "printer.example.internal").locator('[data-state="unmanaged"]'),
      ).toBeVisible();

      await page.goto("/timeline");
      await expect(page.getByText("DNS records of lan synced")).toBeVisible();
    });
  });
