// End-to-end walk of the second context engine (specs/071-second-context-engine), against the demo
// stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake sources (IP_LLM_KIND=fake, IP_FAKE_SOURCE=true),
// which include a personal source `notes` served by an in-process fake MCP server. A configured
// source is searched for every question; `personal` is a label. A question about a demo note cites
// `notes`, and the Sources line reads "notes (personal)". Settings points at the context engines in the Estate (spec 082) and no longer lists sources. CI only.
import { expect, type Page, test } from "@playwright/test";

const QUESTION = "Where is my spare disk kept?";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

async function ask(page: Page, label: string): Promise<void> {
  await page.getByLabel(label).fill(QUESTION);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
}

test.describe("personal sources", () => {
  test.setTimeout(120_000);

  test("a question cites notes, and the Sources line marks it personal", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/ask");

    // No switch: the composer has no personal-sources choice.
    await expect(page.getByLabel("Ask a question")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Personal sources" })).toHaveCount(0);

    await ask(page, "Ask a question");
    const turn = page.locator("[data-slot=turn]").first();
    await expect(turn).toHaveAttribute("data-status", "done", { timeout: 40_000 });
    await expect(turn.locator("[data-slot=sources-searched]")).toContainText("notes (personal)");
    await expect(turn.locator("[data-slot=citation-chip]").first()).toBeVisible();
    await expect(turn).toContainText("spare disk");
  });

  test("Settings no longer lists sources: it links to the context engines", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/settings?open=context-engines");
    await expect(page.getByText("Context engines are now in the Estate.")).toBeVisible();
    await expect(page.getByRole("table", { name: "Configured sources" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /add source|edit source/i })).toHaveCount(0);
    await page.getByRole("link", { name: "Open the context engines" }).click();
    await expect(page).toHaveURL(/\/estate\/engines$/);
    await expect(page.getByRole("heading", { name: "Context engines", level: 1 })).toBeVisible();
  });
});
