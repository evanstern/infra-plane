// End-to-end walk of specs/057-secret-inventory/quickstart.md sections 1 to 3, against the demo
// stack (IP_SECRETS=fake, IP_DESIRED_STATE=fake, IP_RUNTIME=fake, IP_CATALOG=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake secret source holds names, folders and times only: db-password (200 days old, rule 180
// days: overdue), api-key (due), session-secret (fresh), legacy-token (no times: unknown),
// backup-token (no rule), and two shop references the manager does not hold (unmanaged), one of
// them with a value written in a compose file. No value exists anywhere in the demo to show.
import { expect, type Page, test } from "@playwright/test";

const HOST = "docker-example-01";
const stackPath = (host: string, stack: string) =>
  `/estate/stacks/${encodeURIComponent(`${host}/${stack}`)}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const pill = (family: string, state: string) => `[data-family="${family}"][data-state="${state}"]`;

test.describe("secret inventory walk", () => {
  test("quickstart 1: the Secrets page, reached from the user menu, lists every state worst first", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate");
    // The menu opens once the page has hydrated: retry the click until it does.
    const item = page.getByRole("menuitem", { name: "Secrets", exact: true });
    await expect(async () => {
      await page.getByRole("button", { name: /^Account menu/ }).click();
      await expect(item).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await item.click();
    await expect(page).toHaveURL(/\/secrets$/);
    await expect(
      page.getByRole("heading", { name: "Secrets", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("list", { name: "Sources", exact: true })).toContainText(
      "secrets-demo",
    );

    const table = page.getByRole("table", { name: "Secrets", exact: true });
    const rows = table.getByRole("row");
    // The header, then the worst state first.
    await expect(rows.nth(1)).toContainText("db-password");
    await expect(rows.nth(1).locator(pill("Secret", "overdue"))).toBeVisible();
    for (const state of ["overdue", "due", "unmanaged", "unknown", "no-rule", "fresh"]) {
      await expect(table.locator(pill("Secret", state)).first()).toBeVisible();
    }

    // One reference carries a value in a compose file: a finding, never the value.
    const findings = page.getByRole("list", { name: "Findings for ADMIN_PASSWORD", exact: true });
    await expect(findings).toContainText("A value is written in a compose file");
    await expect(page.getByRole("list", { name: /^Findings for / })).toHaveCount(1);
  });

  test("quickstart 2: the shop stack's Secrets tab lists its references with their states", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, stackPath(HOST, "shop"));
    await page
      .getByRole("navigation", { name: "Tabs", exact: true })
      .getByRole("link", { name: "Secrets", exact: true })
      .click();
    await expect(page).toHaveURL(/\/secrets$/);
    const table = page.getByRole("table", { name: "Secrets", exact: true });
    await expect(table.getByRole("row", { name: /db-password/ })).toContainText("overdue");
    await expect(table.getByRole("row", { name: /ADMIN_PASSWORD/ })).toContainText("unmanaged");
    await expect(table.getByRole("row", { name: /session-secret/ })).toHaveCount(0);
  });

  test("quickstart 3: the Inbox holds the overdue secret, and its action opens the runbook", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/inbox");
    const row = page.locator('a[href^="/inbox/secret.rotation-overdue"]');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Secret db-password is overdue for rotation");
    await row.click();
    const detail = page.getByRole("article", { name: /Secret db-password is overdue/ });
    await expect(detail).toBeVisible();
    await expect(
      detail.getByRole("link", { name: "Open the runbook", exact: true }),
    ).toHaveAttribute("href", "https://example.internal/runbooks/rotate");
    await expect(detail.getByRole("table", { name: "The secret", exact: true })).toContainText(
      "200 days",
    );
  });
});
