// End-to-end walk of specs/030-backup-proof/quickstart.md sections 3 to 5, against the demo stack.
// Start the stack first: docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { expect, type Page, test } from "@playwright/test";

const CONTROL = process.env.IP_FAKE_CONTROL_URL ?? "http://127.0.0.1:9500";

async function signIn(page: Page): Promise<void> {
  // `/` lands on the Inbox now (spec 034); this walk starts on the Estate page.
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

async function openBackups(page: Page): Promise<void> {
  // The Backups report is an Estate report at its own address (spec 032), not a top bar link.
  await page.goto("/estate/reports/backups");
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
    await openBackups(page);

    // Both sources are named, and both are reachable.
    const sources = page.getByTestId("backup-sources");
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
    await expect(subjectRow(page, "service:queue")).toContainText("no backup");

    // Spec 109: the demo hypervisor has two scheduled jobs; demo-off (vm:9004) is in neither.
    await expect(subjectRow(page, "vm:9004")).toContainText("Not scheduled");
    await expect(subjectRow(page, "vm:9001")).toContainText("demo-nightly");
    await expect(subjectRow(page, "vm:9001")).not.toContainText("Not scheduled");

    // The archive with a wrong sidecar fails verification.
    await expect(subjectRow(page, "service:wiki")).toContainText("verification failed");
    // The archive with a correct sidecar passes the source check (spec 102) and is only unproven.
    await expect(subjectRow(page, "service:db")).toContainText("checked");
    // "unproven" until the proof test below has run once on this stack; "passed" after.
    await expect(subjectRow(page, "service:db")).toContainText(/unproven|passed/);
    await expect(subjectRow(page, "service:db")).not.toContainText("verification failed");

    // Undeclared folder and orphaned VM backup are listed, not checked, and carry no flag.
    const undeclared = subjectRow(page, "service:orphan-share");
    await expect(undeclared).toContainText("not declared");
    await expect(undeclared).toContainText("not checked");
    await expect(undeclared).not.toContainText("no backup");
    const orphaned = subjectRow(page, "vm:9999");
    await expect(orphaned).toContainText("not in inventory");
    await expect(orphaned).not.toContainText("no backup");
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
    await subjectRow(page, "service:db").getByRole("link", { name: "db", exact: true }).click();
    await expect(page.getByRole("heading", { name: "db", level: 1 })).toBeVisible();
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
    await watcher.goto("/backups");
    const before = await subjectRow(watcher, "vm:9001").innerText();

    await page.goto("/backups/vm%3A9001");
    await page.getByRole("button", { name: "Back up now" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByRole("heading", { name: /Back up/ })).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();
    await expect(page.getByRole("log", { name: "Task log" })).toBeVisible();

    // The newest backup is now seconds old. Compare with the text from before.
    await expect(subjectRow(watcher, "vm:9001")).not.toHaveText(before, { timeout: 20_000 });
    await expect(subjectRow(watcher, "vm:9001")).toContainText(/\d+s ago|just now|(^|\D)0m ago/);
  });
});
