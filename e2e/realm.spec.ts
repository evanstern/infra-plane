// End-to-end walk of specs/125-adopter-manifest, against the demo stack: Settings > Realm shows
// where each section and variable came from, and the secrets by name as set, with no secret value
// anywhere on the page. The demo has no manifest, so every section reads Default.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

test.describe("realm view", () => {
  test("Settings > Realm lists sources and secrets by name, never a value", async ({ page }) => {
    await signIn(page);
    await page.goto("/settings?open=realm");
    const section = page.locator("#realm");
    await expect(section.getByRole("heading", { name: "Realm" })).toBeVisible();
    await expect(section.getByText(/No manifest/)).toBeVisible();

    const sections = section.getByRole("table", { name: "Configuration sections" });
    const drills = sections.getByRole("row").filter({ hasText: "IP_DRILLS_FILE" });
    await expect(drills.getByText("Environment (deprecated)")).toBeVisible();
    const storage = sections.getByRole("row").filter({ hasText: "IP_STORAGE_FILE" });
    await expect(storage.getByText("Default")).toBeVisible();

    const vars = section.getByRole("table", { name: "Configuration variables" });
    const secret = vars.getByRole("row").filter({ hasText: "IP_SESSION_SECRET" });
    await expect(secret.getByText("set", { exact: true })).toBeVisible();

    // Names and states only: the demo's secret values never reach the browser.
    await expect(section.getByText(/demo-only/i)).toHaveCount(0);
  });
});
