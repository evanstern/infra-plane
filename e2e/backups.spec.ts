// End-to-end walk of specs/030-backup-proof/quickstart.md sections 3 to 5, against the demo stack.
// Start the stack first: docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { expect, type Page, test } from "@playwright/test";

const CONTROL = process.env.IP_FAKE_CONTROL_URL ?? "http://127.0.0.1:9500";

async function signIn(page: Page): Promise<void> {
  // `/` lands on the Inbox now (spec 034); this walk starts on the Estate page.
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

// The report opens on Needs you; `?tab=all` opens it on every subject (spec 158).
async function openBackups(page: Page, tab: "needs" | "all" = "all"): Promise<void> {
  // The Backups report is an Estate report at its own address (spec 032), not a top bar link.
  await page.goto(tab === "all" ? "/estate/reports/backups?tab=all" : "/estate/reports/backups");
  await expect(page.getByRole("heading", { name: "Backups", level: 1 })).toBeVisible();
  await expect(page.locator("[data-slot=backup-row]").first()).toBeVisible();
}

const subjectRow = (page: Page, key: string) =>
  page.locator(`[data-slot=backup-row][data-subject="${key}"]`);

test.describe("backup proof walk", () => {
  test.afterEach(async () => {
    // Always put the fake's backup listing back, even when a test failed halfway.
    await fetch(`${CONTROL}/backups/unreachable`, { method: "DELETE" }).catch(() => undefined);
  });

  test("state: flagged subjects first, undeclared and orphaned listed, unverified not a flag", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await signIn(page);
    await openBackups(page, "needs");

    // The sources line is folded to one line; unfold it to see both sources.
    const sources = page.getByTestId("backup-sources");
    await sources.getByText(/from \d+ sources?/).click();
    await expect(sources).toContainText("hypervisor");
    await expect(sources).toContainText("archive");

    // The two subjects with no backup sort before any other flag. The archive adapter skips
    // fixtures modified in the last 60 s, and the demo refreshes every 30 s, so reload between attempts.
    await expect(async () => {
      await page.reload();
      await expect(page.locator("[data-slot=backup-row]").first()).toBeVisible();
      const keys = await page
        .locator("[data-slot=backup-row]")
        .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-subject")));
      expect(new Set(keys.slice(0, 2))).toEqual(new Set(["service:queue", "vm:9004"]));
    }).toPass({ timeout: 120_000, intervals: [2_000, 5_000, 10_000] });
    // A Needs you row says what is wrong in words (spec 158).
    await expect(subjectRow(page, "service:queue")).toContainText("No backup yet");

    // Spec 109: the demo hypervisor has two scheduled jobs; demo-off (vm:9004) is in neither.
    // The schedule itself is on the VM's Backups tab; the report says only what is wrong.
    await expect(subjectRow(page, "vm:9004")).toContainText("Not on a schedule");
    await expect(subjectRow(page, "vm:9001")).toHaveCount(0);

    // The archive with a wrong sidecar fails the store's check.
    await expect(subjectRow(page, "service:wiki")).toContainText("The store's check failed");
    // The archive with a correct sidecar passes the check (spec 102) and is not flagged for it.
    await expect(subjectRow(page, "service:db")).not.toContainText("The store's check failed");

    // Every subject is one tab away, and a VM's row opens its own Backups tab.
    await page.getByRole("tab", { name: /All/ }).click();
    await expect(page).toHaveURL(/tab=all/);
    await expect(subjectRow(page, "vm:9001")).toHaveAttribute("href", "/estate/vms/9001/backups");
    // "never proved" until the proof test below has run once on this stack; "passed" after.
    await expect(subjectRow(page, "service:db")).toContainText(/never proved|passed/);

    // Undeclared folder and orphaned VM backup are listed, not checked, and carry no flag.
    const undeclared = subjectRow(page, "service:orphan-share");
    await expect(undeclared).toContainText("not declared");
    await expect(undeclared).not.toContainText("No backup");
    const orphaned = subjectRow(page, "vm:9999");
    await expect(orphaned).toContainText("not in inventory");
    await expect(orphaned).not.toContainText("No backup");
  });

  test("an unreachable source is named and recovers", async ({ page }) => {
    // Two demo refreshes (30 s each) can pass before the alert shows and clears: the default
    // 60 s budget was already at 55 s on green runs.
    test.setTimeout(120_000);
    await signIn(page);
    await openBackups(page);
    const res = await fetch(`${CONTROL}/backups/unreachable`, { method: "POST" });
    expect(res.status).toBe(204);
    // The next refresh (every 30 s in the demo) pushes the change to the open page.
    await expect(page.getByRole("alert")).toContainText("Source hypervisor is unreachable", {
      timeout: 50_000,
    });
    await fetch(`${CONTROL}/backups/unreachable`, { method: "DELETE" });
    await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 50_000 });
  });

  test("restore proof: record a passed proof and see it on the page and in the audit log", async ({
    page,
  }) => {
    await signIn(page);
    await openBackups(page);
    await subjectRow(page, "service:db").click();
    // The demo catalog has no "db" service, so the row opens the standalone subject page, where
    // the proof form is.
    await expect(page).toHaveURL(/\/estate\/reports\/backups\/service(:|%3A)db/);
    // The form is one click away, in the footer (spec 157).
    await page.getByText("Record a restore you did by hand").click();
    const form = page.getByRole("form", { name: "Record restore proof" });
    await form.getByLabel("Restored to").fill("scratch-host");
    await form.getByLabel("What you checked").fill("Unpacked the archive and listed its files");
    await form.getByLabel("Passed").check();
    await form.getByRole("button", { name: "Record restore proof" }).click();
    // The proof shows inside the backup it proved: the list marks that backup "restore proved".
    await expect(page.locator("[data-slot=backup-item] [data-slot=proof-mark]").first()).toHaveText(
      "restore proved",
    );

    await openBackups(page);
    await expect(subjectRow(page, "service:db")).toContainText("passed 0d ago");
    await expect(subjectRow(page, "service:db")).not.toContainText("unproven");

    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Audit", exact: true }).click();
    await expect(page.getByText("backups.record_proof").first()).toBeVisible();
    await expect(page.getByText("Fake Operator").first()).toBeVisible();
  });

  test("back up now: plan, approve, apply, and the Backups page updates without a reload", async ({
    page,
    context,
  }) => {
    await signIn(page);
    // A second page stays open on Backups and must update on its own.
    const watcher = await context.newPage();
    await watcher.goto("/estate/reports/backups?tab=all");
    const before = await subjectRow(watcher, "vm:9001").innerText();

    await page.goto("/backups/vm%3A9001");
    await page.getByRole("button", { name: "Back up now" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByRole("heading", { name: /Back up/ })).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();
    await expect(page.getByRole("log", { name: "Task log" })).toBeVisible();

    // The newest backup is now seconds old. Compare with the text from before.
    await expect(subjectRow(watcher, "vm:9001")).not.toHaveText(before, { timeout: 20_000 });
    await expect(subjectRow(watcher, "vm:9001")).toContainText(/\d+s ago|just now|(^|\D)0m ago/);
  });
});
