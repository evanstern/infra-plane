// End-to-end walk of specs/132-knowledge-graph-view (SC9), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// From the page of demo-web (VM 9001) it opens the estate map in Documents mode, sees a document
// that declares the VM in its front matter (solid), a document that only mentions it (a guess,
// dashed) and the fake engine's edge to demo-db, then turns guesses off. Read only. CI only; not
// run locally.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("knowledge graph walk", () => {
  test("focus a demo VM, see a declared document and a guess, hide the guesses", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/vms/9001");

    // The VM's page links to the map focused on it.
    await page.getByRole("link", { name: "Open in map" }).click();
    await page.waitForURL(/\/estate\/map\?focus=vm%3A9001/);
    await expect(page.getByRole("button", { name: "Documents" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // The focus, a neighbour the fake engine adds, and the two documents.
    await expect(page.locator('button[data-key="vm:9001"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('button[data-key="vm:9002"]')).toBeVisible();
    const declared = page.locator('[data-doc="docs:vm-9001-notes"]:visible');
    const guess = page.locator('[data-doc="docs:rack-notes"]:visible');
    await expect(declared).toBeVisible();
    await expect(declared).toHaveAttribute("data-basis", "linked");
    await expect(guess).toBeVisible();
    await expect(guess).toHaveAttribute("data-basis", "search");
    await expect(page.locator('path[data-doc-line="docs:rack-notes"]')).toHaveAttribute(
      "stroke-dasharray",
      /\d/,
    );
    await expect(page.locator('path[data-doc-line="docs:vm-9001-notes"]')).not.toHaveAttribute(
      "stroke-dasharray",
      /\d/,
    );

    // Guesses off: the dashed document goes, the declared one stays.
    await page.getByLabel("Show guesses").click();
    await expect(page.getByLabel("Show guesses")).not.toBeChecked();
    await expect(guess).toHaveCount(0);
    await expect(declared).toBeVisible();
    await expect(page).toHaveURL(/guesses=off/);

    // Clicking an entity refocuses on it.
    await page.locator('button[data-key="vm:9002"]').click();
    await expect(page).toHaveURL(/focus=vm%3A9002/);
    await expect(page.locator('button[data-key="vm:9002"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
