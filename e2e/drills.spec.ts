// End-to-end walk of specs/049-restore-drills (user story 1), against the demo stack with
// IP_DRILL=fake: the fake VMs' backups restore into a fake pool of throwaway targets.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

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

    const drills = page.getByRole("region", { name: "Drills" });
    await expect(drills).toBeVisible();
    await expect(drills.getByText(/boot and guest agent only/i)).toBeVisible();
    await drills.getByRole("button", { name: "Plan a drill" }).click();

    await page.waitForURL(/\/plans\/[^/]+$/);
    const planUrl = page.url();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    // The Backups tab now lists a passed proof by drill, linking to the plan, and the Drills
    // section shows the latest drill as passed.
    await page.goto("/estate/vms/9001/backups");
    const byDrill = page.getByRole("link", { name: "by drill" }).first();
    await expect(byDrill).toBeVisible();
    await expect(page.getByLabel("Restore passed").first()).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Drills" }).getByLabel("Drill passed"),
    ).toBeVisible();
    await byDrill.click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    expect(page.url()).toBe(planUrl);
  });

  test("the Inbox link opens the plan on arrival", async ({ page }) => {
    await signIn(page);
    await page.goto("/estate/vms/9001/backups?plan=drill.run#drills");
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
  });
});
