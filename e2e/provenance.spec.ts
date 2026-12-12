// End-to-end walk of sentence provenance (specs/069-sentence-provenance), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake document source (IP_LLM_KIND=fake,
// IP_FAKE_SOURCE=true). Three questions show the three marks; a fourth, where the roster document
// and live state name different nodes for one VM, shows the sources-disagree mark and opens the
// side-by-side view with live state first and labelled followed. CI only.
import { expect, type Page, test } from "@playwright/test";

async function ask(page: Page, question: string): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/ask");
  await expect(page.getByRole("heading", { name: "Ask", exact: true })).toBeVisible();
  await page.getByLabel("Ask a question").fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.waitForURL(/\/ask\/.+/);
  await expect(page.locator("[data-slot=turn]").first()).toHaveAttribute("data-status", "done", {
    timeout: 40_000,
  });
}

const turn = (page: Page) => page.locator("[data-slot=turn]").first();
const sentence = (page: Page, text: string) =>
  turn(page).locator("[data-slot=sentence]", { hasText: text });

test.describe("sentence provenance", () => {
  test.setTimeout(180_000);

  test("a document sentence reads documented, a live one observed", async ({ page }) => {
    await ask(page, "Where is the backup runbook kept?");
    await expect(
      sentence(page, "backup runbook is kept at").locator("[data-slot=provenance-mark]"),
    ).toHaveAttribute("data-state", "documented");

    await ask(page, "Which VMs are running on node-a right now?");
    const live = sentence(page, "are running on node-a");
    await expect(live.locator("[data-slot=provenance-mark]")).toHaveAttribute(
      "data-state",
      "observed",
    );
    // The mark sits after the chips and carries a text label for screen readers.
    await expect(live.locator("[data-slot=provenance-mark] .sr-only")).toHaveText(
      "observed (provenance)",
    );
  });

  test("a sentence the model reasoned reads inferred", async ({ page }) => {
    await ask(page, "When will the next backups run?");
    await expect(
      sentence(page, "run nightly at 02:00").locator("[data-slot=provenance-mark]"),
    ).toHaveAttribute("data-state", "documented");
    const inferred = sentence(page, "the next backups");
    await expect(inferred.locator("[data-slot=provenance-mark]")).toHaveAttribute(
      "data-state",
      "inferred",
    );
    // The marker is stripped from the text.
    await expect(inferred).not.toContainText("[inferred]");
  });

  test("a disagreement shows the mark and opens both excerpts, live first", async ({ page }) => {
    await ask(page, "Which node is demo-web on, by the roster and by live state?");
    const row = sentence(page, "in the roster");
    await expect(row).not.toContainText("differs");
    const mark = row.getByRole("button", { name: /sources disagree/i });
    await expect(mark).toBeVisible();
    await mark.click();

    const view = page.locator("[data-slot=sources-disagree]");
    await expect(view).toBeVisible();
    const sides = view.locator("[data-slot=disagreement-side]");
    await expect(sides).toHaveCount(2);
    await expect(sides.nth(0)).toHaveAttribute("data-followed", "true");
    await expect(sides.nth(0)).toContainText("Live state, followed");
    await expect(sides.nth(1)).not.toContainText("Live state, followed");
    await expect(sides.nth(1)).toContainText("The roster places demo-web on node-b.");
    for (const side of [sides.nth(0), sides.nth(1)]) {
      await expect(side).toContainText("Source");
      await expect(side).toContainText("Version");
      await expect(side).toContainText("Last updated");
    }
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
  });
});
