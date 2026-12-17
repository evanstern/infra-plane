// End-to-end walk of specs/049-restore-drills (user story 1), against the demo stack with
// IP_DRILL=fake: the fake VMs' backups restore into a fake pool of throwaway targets.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

// The drill's checks are one click away in the footer; a backup shows its proof when opened.
const drillsItem = (page: Page) => page.locator("details#drills");

async function openDrills(page: Page) {
  const item = drillsItem(page);
  await expect(item).toBeVisible();
  await item.getByText("What a drill checks").click();
  return item;
}

async function openBackups(page: Page) {
  const summaries = page.locator("[data-slot=backup-item] > summary");
  await expect(summaries.first()).toBeVisible();
  for (const summary of await summaries.all()) await summary.click();
}

async function signIn(page: Page): Promise<void> {
  // `/` lands on the Inbox, so the walk starts on the Estate page.
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

test.describe("restore drills", () => {
  test("plan a drill from the Backups tab, approve, apply, and see a passed proof by drill", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.goto("/estate/vms/9001/backups");

    const drills = await openDrills(page);
    // The demo declares a database check, an http check and an advisory command check.
    const declared = drills.getByRole("list", { name: "Declared checks" });
    await expect(declared.getByText(/postgres shop: select count/)).toBeVisible();
    await expect(
      declared.getByText(/GET http:\/\/localhost:8080\/health, expect 200/),
    ).toBeVisible();
    await expect(declared.getByText(/run systemctl is-active backup-agent/)).toBeVisible();
    await expect(declared.getByText("(advisory)")).toBeVisible();
    await expect(drills.getByText(/boot and guest agent only/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Run a restore drill" }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    const planUrl = page.url();
    // The plan preview lists each check and how the in-guest ones log in.
    await page.getByRole("tab", { name: /^Checks/ }).click();
    const planChecks = page.getByRole("list", { name: "Drill checks" });
    await expect(planChecks.getByText(/as local user postgres/)).toBeVisible();
    await expect(planChecks.getByText(/advisory/)).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    // The Backups tab now lists a passed proof by drill inside its backup, linking to the plan, and the drills
    // item shows the latest drill as passed.
    await page.goto("/estate/vms/9001/backups");
    await openBackups(page);
    const byDrill = page.getByRole("link", { name: "by drill" }).first();
    await expect(byDrill).toBeVisible();
    await expect(page.getByLabel("Restore passed").first()).toBeVisible();
    await (await openDrills(page)).getByLabel("Drill passed").waitFor();
    // The proof lists the new checks with their results: database and http passed, the advisory
    // command check failed (and did not fail the proof).
    const proofChecks = page.getByRole("list", { name: "Proof checks" }).first();
    await expect(proofChecks.getByText(/^database postgres: passed$/)).toBeVisible();
    await expect(
      proofChecks.getByText(/^http http:\/\/localhost:8080\/health: passed$/),
    ).toBeVisible();
    await expect(proofChecks.getByText(/^command systemctl: failed \(advisory\)$/)).toBeVisible();
    await byDrill.click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    expect(page.url()).toBe(planUrl);
  });

  test("plan a drill for service:db, apply it, and see a passed proof by drill with unpack, file and command checks", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);
    // The demo's db is a declared backup subject, not a catalog service: its page is the report.
    await page.goto("/estate/reports/backups/service:db");

    const drills = await openDrills(page);
    // The demo's db declares one file and one command; unpack always runs first.
    const declared = drills.getByRole("list", { name: "Declared checks" });
    await expect(declared.getByText("the archive into the scratch folder")).toBeVisible();
    await expect(declared.getByText("/data/db.sqlite")).toBeVisible();
    await expect(declared.getByText("run ls data")).toBeVisible();
    await expect(drills.getByText(/boot and guest agent/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Run a restore drill" }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    const planUrl = page.url();
    // The preview names the scratch folder, the archive and the unpack tool, and starts nothing.
    await expect(page.getByText(/scratch folder/).first()).toBeVisible();
    await expect(page.getByText(/db-2026-12-01\.tar\.zst/).first()).toBeVisible();
    // The brief's "Touches" fact says nothing of the service is touched or started.
    await expect(
      page.locator("[data-slot=brief-facts]").getByText(/no service is started/i),
    ).toBeVisible();
    await page.getByRole("tab", { name: /^Checks/ }).click();
    const planChecks = page.getByRole("list", { name: "Drill checks" });
    await expect(planChecks.getByText("the archive into the scratch folder")).toBeVisible();
    await expect(planChecks.getByText(/file \/data\/db\.sqlite/)).toBeVisible();
    await expect(planChecks.getByText(/run ls data/)).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    await page.goto("/estate/reports/backups/service:db");
    await openBackups(page);
    const byDrill = page.getByRole("link", { name: "by drill" }).first();
    await expect(byDrill).toBeVisible();
    await expect(page.getByLabel("Restore passed").first()).toBeVisible();
    await (await openDrills(page)).getByLabel("Drill passed").waitFor();
    const proofChecks = page.getByRole("list", { name: "Proof checks" }).first();
    await expect(proofChecks.getByText(/^unpack: passed$/)).toBeVisible();
    await expect(proofChecks.getByText(/^file \/data\/db\.sqlite: passed$/)).toBeVisible();
    await expect(proofChecks.getByText(/^command ls: passed$/)).toBeVisible();
    await expect(page.getByText(/scratch folder on/).first()).toBeVisible();
    await byDrill.click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    expect(page.url()).toBe(planUrl);
  });

  test("the Inbox link opens the plan on arrival", async ({ page }) => {
    await signIn(page);
    await page.goto("/estate/vms/9001/backups?plan=drill.run#drills");
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(
      page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }),
    ).toBeVisible();
  });

  test("the Inbox link for a service opens its drill plan on arrival", async ({ page }) => {
    await signIn(page);
    await page.goto("/estate/reports/backups/service:db?plan=drill.run#drills");
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(
      page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }),
    ).toBeVisible();
    await expect(
      page.locator("[data-slot=brief-facts]").getByText(/no service is started/i),
    ).toBeVisible();
  });
});
