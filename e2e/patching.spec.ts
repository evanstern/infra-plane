// End-to-end walk of specs/063-vm-patching (user stories 1 and 2), against the demo stack with
// IP_HYGIENE=fake: demo-web (VM 9001) has security updates and patches cleanly, demo-db (VM 9002)
// has two ordinary updates and needs a reboot once they are installed.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally. It runs after hygiene.spec.ts (serial, by file name), which expects
// demo-web to still have security updates, so this file is the one that changes the fake's state.
import { expect, type Page, test } from "@playwright/test";

const TITLE = "E2E collect host hygiene for patching";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

const rowOf = (page: Page) =>
  page
    .getByRole("list", { name: "Schedules" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: TITLE }) });

/** Collect host hygiene once through a schedule, so the Health tabs have facts, then remove it. */
async function collectOnce(page: Page): Promise<void> {
  await page.goto("/agents#schedules");
  await page.getByRole("button", { name: "New schedule" }).click();
  const form = page.getByRole("form", { name: "New schedule" });
  await form.getByLabel("Title").fill(TITLE);
  await form.getByLabel("Job").selectOption({ label: "Collect host hygiene" });
  await form.getByLabel("Every", { exact: true }).fill("6");
  await form.getByLabel("Unit").selectOption("hours");
  await form.getByRole("button", { name: "Create schedule" }).click();
  await expect(rowOf(page)).toBeVisible();
  await rowOf(page)
    .getByRole("button", { name: /^Run now/ })
    .click();
  const pill = rowOf(page).locator('[data-slot="status-badge"][data-family="Step"]');
  await expect(pill).toHaveAttribute("data-state", "succeeded", { timeout: 60_000 });
  await rowOf(page)
    .getByRole("button", { name: /^More actions/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete schedule" }).click();
  await expect(rowOf(page)).toHaveCount(0);
}

async function approveAndApply(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("outcome: succeeded")).toBeVisible();
}

test.describe("patch a VM through a gated plan", () => {
  test("security updates on demo-web: snapshot first, approve, apply, then the security updates are gone", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await signIn(page);
    await collectOnce(page);

    await page.goto("/estate/vms/9001/health");
    const section = page.getByRole("region", { name: "Host hygiene" });
    await expect(section.getByText("12 pending, 3 security")).toBeVisible();
    await section.getByRole("button", { name: "Plan security updates" }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    const steps = page.getByRole("list", { name: "Steps" });
    const rows = steps.getByRole("listitem");
    await expect(rows.nth(0)).toContainText("Take a snapshot");
    await rows.nth(0).getByRole("button").click();
    await expect(
      rows
        .nth(0)
        .getByText(/ip-safety-[0-9a-f]{8}/)
        .first(),
    ).toBeVisible();
    await expect(steps.getByText("Install the pending updates")).toBeVisible();
    await page.getByRole("tab", { name: "What it touches" }).click();
    await expect(page.getByRole("heading", { name: "Packages" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Packages to update" })).toContainText("openssl");

    await approveAndApply(page);
    const result = page.locator('[data-slot="patch-outcome"]');
    await expect(result).toContainText("3 packages changed");
    await expect(result).toContainText("No reboot required");

    // The fresh facts replace the old ones: the security updates are installed.
    await page.goto("/estate/vms/9001/health");
    await expect(section.getByText("0 security", { exact: false })).toBeVisible();
    await expect(section.getByRole("button", { name: "Plan security updates" })).toHaveCount(0);
  });

  test("a patch that needs a reboot offers Plan a reboot on demo-db", async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page);
    await page.goto("/estate/vms/9002/health");
    const section = page.getByRole("region", { name: "Host hygiene" });
    // No security update is pending here, so only the plan for every update is offered.
    await expect(section.getByRole("button", { name: "Plan security updates" })).toHaveCount(0);
    await section.getByRole("button", { name: "Plan all updates" }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    await approveAndApply(page);
    const result = page.locator('[data-slot="patch-outcome"]');
    await expect(result).toContainText("Reboot required");
    await result.getByRole("button", { name: "Plan a reboot" }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Restart demo-db", level: 1 })).toBeVisible();
  });
});
