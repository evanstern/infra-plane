// End-to-end walk of specs/048-host-hygiene (user stories 1 and 2), against the demo stack with
// IP_HYGIENE=fake: demo-web (VM 9001) has security updates, demo-db (9002) needs a reboot, demo-ci
// (9003) is current, and demo-off (9004) is unreachable.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

const TITLE = "E2E collect host hygiene";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const rowOf = (page: Page) =>
  page
    .getByRole("list", { name: "Schedules" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: TITLE }) });

test.describe("host hygiene", () => {
  test("collect once, then read the Health tab and the Hygiene report", async ({ page }) => {
    test.setTimeout(180_000);

    // Collection: add a schedule for Collect host hygiene on Automation and run it now.
    await signIn(page, "/agents#schedules");
    await expect(page.getByRole("heading", { name: "Automation", level: 1 })).toBeVisible();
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

    // Story 1: the VM's Health tab shows security updates and the counts.
    await page.goto("/estate/vms/9001/health");
    const section = page.getByRole("region", { name: "Host hygiene" });
    await expect(section.locator('[data-family="Hygiene"]')).toHaveAttribute(
      "data-state",
      "security",
    );
    await expect(section.getByText("security updates", { exact: true })).toBeVisible();
    await expect(section.getByRole("table", { name: "Accounts" })).toBeVisible();
    await expect(section.getByRole("table", { name: "SSH keys" })).toBeVisible();

    // Story 2: the report lists every host, the unreachable one as not collected, and the key table.
    await page.goto("/estate/reports/hygiene");
    await expect(page.getByRole("heading", { name: "Hygiene", level: 1 })).toBeVisible();
    // Needs you: the host with security updates says so, the unreachable one says why.
    const hostRow = (name: RegExp) => page.locator('[data-slot="report-row"]', { hasText: name });
    await expect(hostRow(/demo-web/)).toContainText("security update");
    await expect(hostRow(/demo-off/)).toContainText("Not collected");
    // All: every host with its pill, then the key table.
    await page.getByRole("tab", { name: /All/ }).click();
    await expect(hostRow(/demo-web/)).toBeVisible();
    await expect(hostRow(/demo-db/)).toBeVisible();
    await expect(hostRow(/demo-off/).locator('[data-family="Hygiene"]')).toHaveAttribute(
      "data-state",
      "unknown",
    );
    const keys = page.getByRole("table", { name: "SSH keys across hosts" });
    await expect(keys.getByRole("row")).not.toHaveCount(1);

    // Clean up the schedule.
    await page.goto("/agents#schedules");
    await rowOf(page)
      .getByRole("button", { name: /^More actions/ })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete schedule" }).click();
    await expect(rowOf(page)).toHaveCount(0);
  });
});
