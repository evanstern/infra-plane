// End-to-end walk of the second context engine (specs/071-second-context-engine), against the demo
// stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake sources (IP_LLM_KIND=fake, IP_FAKE_SOURCE=true),
// which include a personal source `notes` served by an in-process fake MCP server. The Personal
// sources switch is off by default; with it on, a question about a demo note cites `notes`; with
// it off, `notes` is not searched. Settings > Sources lists the source. CI only.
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

  test("the switch is off by default; on, the answer cites notes; off, notes is not searched", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/ask");

    const toggle = page.getByRole("checkbox", { name: "Personal sources" });
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();

    // On: the answer cites the demo note and the Sources line marks it.
    await toggle.check();
    await ask(page, "Ask a question");
    const turn = page.locator("[data-slot=turn]").first();
    await expect(turn).toHaveAttribute("data-status", "done", { timeout: 40_000 });
    await expect(turn.locator("[data-slot=sources-searched]")).toContainText("notes (personal)");
    await expect(turn.locator("[data-slot=citation-chip]").first()).toBeVisible();
    await expect(turn).toContainText("spare disk");
    // The choice stays for this conversation.
    await expect(page.getByRole("checkbox", { name: "Personal sources" })).toBeChecked();

    // Off, in a new conversation: the same question does not search notes.
    await page.goto("/ask");
    const fresh = page.getByRole("checkbox", { name: "Personal sources" });
    await expect(fresh).not.toBeChecked();
    await ask(page, "Ask a question");
    const second = page.locator("[data-slot=turn]").first();
    await expect(second).toHaveAttribute("data-status", "done", { timeout: 40_000 });
    await expect(second.locator("[data-slot=sources-searched]")).not.toContainText("notes");
    await expect(second.locator("[data-slot=citation-chip]")).toHaveCount(0);
  });

  test("Settings > Sources lists the source, read-only", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/settings");
    const table = page.getByRole("table", { name: "Configured sources" });
    await expect(table).toBeVisible();
    const row = table.locator("[data-slot=source-row]", { hasText: "notes" });
    await expect(row).toContainText("Documents");
    await expect(row).toContainText("Yes");
    await expect(row).toContainText("As indexed");
    await expect(page.getByRole("button", { name: /add source|edit source/i })).toHaveCount(0);
  });
});
