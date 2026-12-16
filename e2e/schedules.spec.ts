// End-to-end walk of specs/047-scheduler (user stories 1 and 3), against the demo stack.
// Start the stack first: docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

const TITLE = "E2E check sources";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/agents%23schedules");
  await expect(page.getByRole("heading", { name: "Automation", level: 1 })).toBeVisible();
}

const rowOf = (page: Page) =>
  page
    .getByRole("list", { name: "Schedules" })
    .getByRole("listitem")
    .filter({
      has: page.getByRole("heading", { name: TITLE }),
    });

test.describe("schedules", () => {
  test("create, run now, pause, resume and delete a schedule", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await expect(page.getByRole("link", { name: "Automation", exact: true }).first()).toBeVisible();

    // Create an every-5-minutes sources.check schedule.
    await page.getByRole("button", { name: "New schedule" }).click();
    const form = page.getByRole("form", { name: "New schedule" });
    await form.getByLabel("Title").fill(TITLE);
    await form.getByLabel("Job").selectOption("sources.check");
    await form.getByLabel("Every", { exact: true }).fill("5");
    await form.getByLabel("Unit").selectOption("minutes");
    await form.getByRole("button", { name: "Create schedule" }).click();
    await expect(rowOf(page)).toBeVisible();
    await expect(rowOf(page).getByText("Every 5 minutes")).toBeVisible();

    // Run now: a finished Step pill appears (the demo sources decide succeeded or failed).
    await rowOf(page)
      .getByRole("button", { name: /^Run now/ })
      .click();
    const pill = rowOf(page).locator('[data-slot="status-badge"][data-family="Step"]');
    await expect(pill).toHaveAttribute("data-state", /^(succeeded|failed)$/, { timeout: 60_000 });

    // The expansion lists the run.
    await rowOf(page)
      .getByRole("button", { name: /^Show runs/ })
      .click();
    const runs = rowOf(page).getByRole("table", { name: "Recent runs" });
    await expect(runs.getByRole("row")).toHaveCount(2);

    // Pause shows Paused; resume brings the next run back.
    await rowOf(page)
      .getByRole("button", { name: /^More actions/ })
      .click();
    await page.getByRole("menuitem", { name: "Pause" }).click();
    await expect(rowOf(page).getByText("Paused", { exact: true })).toBeVisible();
    await rowOf(page)
      .getByRole("button", { name: /^Resume/ })
      .click();
    await expect(rowOf(page).getByText(/^Next run/)).toBeVisible();

    // Delete asks first.
    await rowOf(page)
      .getByRole("button", { name: /^More actions/ })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(rowOf(page)).toBeVisible();
    await rowOf(page)
      .getByRole("button", { name: /^More actions/ })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete schedule" }).click();
    await expect(rowOf(page)).toHaveCount(0);
  });
});
