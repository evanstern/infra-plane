// End-to-end walk of specs/121-configured-wikis, against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack lists a second wiki in IP_WIKIS_FILE (a placeholder folder, no site data). The walk
// opens Settings, finds the bundled app docs and the file's wiki, adds a wiki in the app over the
// same folder, sees it listed, and removes it again. CI only when Docker is not available locally.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

test.describe("configured wikis", () => {
  test("Settings lists the file's wiki, adds one in the app, and removes it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/settings?open=wikis");
    const section = page.getByTestId("wikis");
    await expect(section.getByRole("heading", { name: "Wikis" })).toBeVisible();

    // The bundled wiki and the file's wiki are listed, each with its origin and version.
    const bundled = section.getByRole("row", { name: /app-docs/ });
    await expect(bundled).toContainText("bundled");
    const lab = section.getByRole("row", { name: /lab-wiki/ });
    await expect(lab).toContainText("wikis file");
    await expect(lab).toContainText("demo-1");
    await expect(lab).toContainText("3");

    // Add a wiki in the app over the same folder.
    await section.getByRole("button", { name: "Add wiki" }).click();
    await section.getByLabel("Name").fill("lab-copy");
    await section.getByLabel("Label").fill("Lab copy");
    await section.getByLabel("Folder").fill("/srv/demo/wikis/lab");
    await section.getByRole("button", { name: "Save wiki" }).click();
    const copy = section.getByRole("row", { name: /lab-copy/ });
    await expect(copy).toBeVisible();
    await expect(copy).toContainText("app");

    // A folder that does not exist is listed with its problem, and the others still work.
    await section.getByRole("button", { name: "Add wiki" }).click();
    await section.getByLabel("Name").fill("lab-gone");
    await section.getByLabel("Label").fill("Lab gone");
    await section.getByLabel("Folder").fill("/srv/demo/wikis/missing");
    await section.getByRole("button", { name: "Save wiki" }).click();
    const gone = section.getByRole("row", { name: /lab-gone/ });
    await expect(gone).toContainText("cannot be read");
    await expect(lab).toContainText("demo-1");

    // Remove both app wikis.
    for (const row of [copy, gone]) {
      await row.getByRole("button", { name: "Remove" }).click();
      await page.getByRole("button", { name: "Remove wiki" }).click();
    }
    await expect(section.getByRole("row", { name: /lab-copy/ })).toHaveCount(0);
    await expect(section.getByRole("row", { name: /lab-gone/ })).toHaveCount(0);
    await expect(lab).toBeVisible();
  });
});
