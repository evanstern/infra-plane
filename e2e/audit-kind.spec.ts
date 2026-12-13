// End-to-end walk of specs/101-audit-polling-reads, against the demo stack: a plan page that
// polls while a change applies writes one get_plan read, not one per reload, and the audit page
// lists changes and decisions first and the read only under "Everything".
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

test.describe("audit log without polling rows", () => {
  test("a polling plan page writes one read; changes show first, reads on request", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.goto("/estate/vms/9003/snapshots");
    await page.getByLabel("Name", { exact: true }).fill(`e2e-audit-${Date.now()}`);
    await page.getByRole("button", { name: "Take snapshot" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    const planId = decodeURIComponent(page.url().split("/plans/")[1] ?? "");
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Apply" }).click();
    // The page reloads the plan every 2 seconds while the change applies; stay for a few reloads.
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
    await page.waitForTimeout(6_000);

    await page.goto("/audit");
    const table = page.getByRole("table");
    await expect(table.getByRole("cell", { name: /approve/ }).first()).toBeVisible();
    await expect(table.getByRole("cell", { name: "get_plan", exact: true })).toHaveCount(0);

    await page.getByLabel("Show").selectOption({ label: "Everything" });
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(table.getByRole("cell", { name: "get_plan", exact: true }).first()).toBeVisible();

    // The same plan's reads in the API: exactly one get_plan row for the whole polling session.
    const res = await page.request.get(
      `/api/audit?kind=read&planId=${encodeURIComponent(planId)}&limit=200`,
    );
    const body = (await res.json()) as { entries: { tool: string }[] };
    expect(body.entries.filter((e) => e.tool === "get_plan")).toHaveLength(1);
  });
});
