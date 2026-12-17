// End-to-end walk of specs/115-credential-broker, against the demo stack with the fake brokers
// (IP_BROKER_PROXMOX=fake): an applied change is done with a short-lived credential, and
// Settings > Credentials lists it by id, revoked, with no secret value anywhere on the page.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

test.describe("short-lived credentials", () => {
  test("an applied snapshot is listed in Settings > Credentials as issued and revoked", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const snap = `e2e-cred-${Date.now()}`;
    await signIn(page);

    await page.goto("/estate/vms/9003/snapshots");
    await page.getByLabel("Name", { exact: true }).fill(snap);
    await page.getByRole("button", { name: "Take snapshot" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();
    const planUrl = page.url();

    await page.goto("/settings?open=credentials");
    const section = page.locator("#credentials");
    await expect(section.getByRole("heading", { name: "Credentials" })).toBeVisible();
    const adapters = section.getByRole("list", { name: "Credential adapters" });
    await expect(adapters.getByRole("listitem")).not.toHaveCount(0);

    // The issued credentials are in the target's Details (the plan's change ran on Proxmox).
    await adapters
      .getByRole("listitem")
      .filter({ hasText: "Proxmox" })
      .getByRole("button", { name: "Details" })
      .click();
    const recent = page.getByRole("dialog").getByRole("table", {
      name: "Recently issued credentials",
    });
    await expect(recent).toBeVisible();
    const row = recent
      .getByRole("row")
      .filter({ has: page.getByRole("link") })
      .first();
    await expect(row).toBeVisible();
    await expect(row.getByText("revoked", { exact: false })).toBeVisible();
    await expect(row.getByRole("link")).toHaveAttribute("href", new URL(planUrl).pathname);

    // The page carries ids only: the demo's fake secret values never reach the browser.
    await expect(section.getByText(/fake-secret/i)).toHaveCount(0);
  });
});
