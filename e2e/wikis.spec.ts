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

    // Each wiki is one line with its state; the origin, notes and version are in Edit or Details.
    const wikiRow = (name: string) => section.getByRole("listitem", { name, exact: true });
    const bundled = wikiRow("app-docs");
    await expect(bundled).toContainText("No problems");
    await bundled.getByRole("button", { name: "Details" }).click();
    await expect(page.getByRole("dialog")).toContainText("bundled");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    const lab = wikiRow("lab-wiki");
    await lab.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("dialog")).toContainText("wikis file");
    await expect(page.getByRole("dialog")).toContainText("demo-1");
    await expect(page.getByRole("dialog")).toContainText("3");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    // Add a wiki in the app over the same folder.
    await section.getByRole("button", { name: "Add wiki" }).click();
    await section.getByLabel("Name").fill("lab-copy");
    await section.getByLabel("Label").fill("Lab copy");
    await section.getByLabel("Folder").fill("/srv/demo/wikis/lab");
    await section.getByRole("button", { name: "Save wiki" }).click();
    const copy = wikiRow("lab-copy");
    await expect(copy).toBeVisible();
    await copy.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("dialog")).toContainText("app");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    // A folder that does not exist is listed with its problem, and the others still work.
    await section.getByRole("button", { name: "Add wiki" }).click();
    await section.getByLabel("Name").fill("lab-gone");
    await section.getByLabel("Label").fill("Lab gone");
    await section.getByLabel("Folder").fill("/srv/demo/wikis/missing");
    await section.getByRole("button", { name: "Save wiki" }).click();
    const gone = wikiRow("lab-gone");
    await expect(gone).toContainText("Cannot be read");
    await expect(lab).toContainText("No problems");

    // Remove both app wikis.
    for (const row of [copy, gone]) {
      await row.getByRole("button", { name: "Edit" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
      await page.getByRole("button", { name: "Remove wiki" }).click();
    }
    await expect(wikiRow("lab-copy")).toHaveCount(0);
    await expect(wikiRow("lab-gone")).toHaveCount(0);
    await expect(lab).toBeVisible();
  });
});
