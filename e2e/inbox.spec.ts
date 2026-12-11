// End-to-end walk of the Inbox (specs/034-inbox), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// `/` lands on the Inbox; an item shows its evidence; snooze needs a reason and an end time and is
// undone from Show; the narrow layout pushes the evidence as its own page; the Quiet panel shows
// when nothing is selected. The demo fake leaves vm:9002 with a failed verification and vm:9004
// with no backup, so those two items are always there.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/");
  await expect(page.getByRole("main")).toBeVisible();
}

// Target the vm:9002 item by its href: the earlier backups spec also leaves a "newest backup
// failed verification" row for the service:wiki item, so a name match alone is ambiguous in CI.
const failedRow = (page: Page) =>
  page.locator('a[href="/inbox/backup.verification-failed%3Avm%3A9002"]');

/** A `datetime-local` value for tomorrow at 09:00 local time. */
function tomorrowAtNine(): string {
  const d = new Date(Date.now() + 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
}

test.describe("inbox", () => {
  test("/ lands on the Inbox: count in the top bar, ranked groups, Quiet panel", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page);
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole("heading", { name: "Inbox", level: 1 })).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Main", exact: true });
    await expect(nav.getByRole("link", { name: /^Inbox, \d+ items? needs? you$/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("heading", { name: /^Cannot wait, \d+ items?$/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^This week, \d+ items?$/ })).toBeVisible();

    // Nothing selected: the Quiet panel answers what is fine.
    const quiet = page.getByRole("region", { name: /Quiet/ });
    await expect(quiet).toBeVisible();
    await expect(quiet.getByText(/\d+ of \d+ sources reporting/)).toBeVisible();
    await expect(quiet.getByRole("list", { name: "Sources reporting" })).toBeVisible();
  });

  test("an item shows its evidence; snooze needs a reason and a time; Show lists it; Undo restores it", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page);
    await failedRow(page).click();

    const detail = page.getByRole("article", { name: /newest backup failed verification/ });
    await expect(detail.getByRole("link", { name: "Back up now" })).toBeVisible();
    await expect(detail.getByRole("table", { name: "Evidence" })).toBeVisible();
    await expect(detail.getByText("Why it is here.")).toBeVisible();
    await expect(page.getByRole("region", { name: /Quiet/ })).toHaveCount(0);

    await detail.getByRole("button", { name: "Snooze" }).click();
    const form = page.getByRole("form", { name: "Snooze" });
    await form.getByRole("button", { name: "Confirm" }).click();
    await expect(form.getByText("Give a reason.")).toBeVisible();
    await expect(form.getByText("Choose when the snooze ends.")).toBeVisible();

    await form.getByLabel("Reason").fill("Waiting for the maintenance window");
    await form.getByLabel("Snooze until").fill(tomorrowAtNine());
    await form.getByRole("button", { name: "Confirm" }).click();

    // The item leaves its group and the list returns to the Quiet panel.
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(failedRow(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Snoozed" })).toBeVisible();

    // The foot line counts it; Show lists it with its end time and an Undo.
    await expect(page.getByText(/\d+ snoozed/)).toBeVisible();
    await page.getByRole("button", { name: "Show" }).click();
    const hidden = page.getByRole("region", { name: "Snoozed and dismissed" });
    await expect(hidden.getByText(/newest backup failed verification/)).toBeVisible();
    await expect(hidden.getByText(/Snoozed until/)).toBeVisible();
    await hidden.getByRole("button", { name: /^Undo .*newest backup failed verification/ }).click();

    await expect(failedRow(page)).toBeVisible();
  });

  test("the top bar count follows a snooze and its undo", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page);
    const link = page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: /^Inbox, \d+ items? needs? you$/ });
    const before = Number(/(\d+)/.exec((await link.textContent()) ?? "")?.[1]);
    await failedRow(page).click();
    await page.getByRole("button", { name: "Dismiss" }).click();
    const form = page.getByRole("form", { name: "Dismiss" });
    await form.getByLabel("Reason").fill("Known and tracked elsewhere");
    await form.getByRole("button", { name: "Confirm" }).click();
    await expect(failedRow(page)).toHaveCount(0);
    await expect(
      page
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("link", { name: new RegExp(`^Inbox, ${before - 1} items? needs? you$`) }),
    ).toBeVisible();
    // Put it back so the next run starts the same.
    await page.getByRole("button", { name: "Show" }).click();
    await page
      .getByRole("region", { name: "Snoozed and dismissed" })
      .getByRole("button", { name: /^Undo/ })
      .click();
    await expect(failedRow(page)).toBeVisible();
  });

  test("narrow: the list alone, the evidence as a pushed page with a way back", async ({
    page,
  }) => {
    await page.setViewportSize(NARROW);
    await signIn(page);
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(failedRow(page)).toBeVisible();
    // The Quiet panel is not beside the list; one quiet line sits under the heading.
    await expect(page.getByRole("region", { name: /Quiet/ })).toBeHidden();
    await expect(page.locator("[data-slot=quiet-line]")).toBeVisible();

    await failedRow(page).click();
    await expect(page).toHaveURL(/\/inbox\/backup\.verification-failed/);
    await expect(
      page.getByRole("article", { name: /newest backup failed verification/ }),
    ).toBeVisible();
    await expect(failedRow(page)).toBeHidden();

    await page.getByRole("link", { name: "Back to the list" }).click();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(failedRow(page)).toBeVisible();
  });

  test("Ask about this opens the assistant panel on the item", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page);
    await failedRow(page).click();
    await page.getByRole("button", { name: "Ask about this" }).click();
    await expect(page.getByRole("complementary", { name: /Assistant/ })).toBeVisible();
    await expect(page.getByText(/Inbox · .*newest backup failed verification/)).toBeVisible();
  });
});
