// A signed-out visitor sees the Sign in card on every route, never the error boundary (TASK-29).
// Runs against the demo stack. Each test uses a fresh context with no cookies.
import { expect, test } from "@playwright/test";

const PATHS = [
  "/",
  "/inbox",
  "/inbox/backup.no-backup%3Avm%3A9004",
  "/vms/9001",
  "/backups",
  "/estate",
  "/estate/nodes/node-a",
  "/estate/vms/9001",
  "/estate/vms/9001/backups",
  "/estate/reports/backups",
  "/settings",
  "/plans",
  "/plans/urn%3Aip%3Aplan%3Amissing",
  "/ask",
  "/ask/urn%3Aip%3Aconversation%3Amissing",
  "/conversations",
  "/audit",
  "/agent-keys",
  "/design",
];

test.use({ storageState: { cookies: [], origins: [] } });

for (const path of PATHS) {
  test(`signed-out visit of ${path} shows the Sign in card`, async ({ page }) => {
    await page.goto(path);
    // The card is in the server HTML. Wait for hydration and the clientLoader to settle first.
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  });
}
