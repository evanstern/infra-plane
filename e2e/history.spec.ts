// End-to-end walk of the history source (specs/070-ask-the-history), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake sources (IP_LLM_KIND=fake, IP_FAKE_SOURCE=true),
// which include a `history` source with demo commits and pull requests. On a VM's Changes tab the
// assistant offers "Why is demo-web configured like this?"; its answer cites the decision record
// from `docs` and the pull request from `history`. CI only.
import { expect, type Page, test } from "@playwright/test";

const QUESTION = "Why is demo-web configured like this?";
const MODIFIER = process.platform === "darwin" ? "Meta" : "Control";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const panel = (page: Page) => page.getByRole("complementary", { name: "Assistant" });

test.describe("ask the history", () => {
  test.setTimeout(120_000);

  test("the Changes tab offers the why-question and its answer cites a pull request", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/vms/9001/changes");
    await page.keyboard.press(`${MODIFIER}+j`);
    await expect(panel(page)).toBeVisible();

    // The Changes tab's profile (spec 070 D7), with the entity's name in the chip.
    await expect(
      panel(page).locator("[data-slot=context-bar]").getByRole("button").first(),
    ).toBeVisible();
    await panel(page).getByRole("button", { name: QUESTION }).first().click();
    await expect(page.getByLabel("Ask the assistant")).toHaveValue(QUESTION);
    await panel(page).getByRole("button", { name: "Ask", exact: true }).click();

    const turn = panel(page).locator("[data-slot=turn]").first();
    await expect(turn).toHaveAttribute("data-status", "done", { timeout: 40_000 });

    // The Sources line names the history source; the answer names the pull request.
    await expect(turn.locator("[data-slot=sources-searched]")).toContainText("history");
    await expect(turn).toContainText("Pull request #11");

    // Two citations: the decision record and the pull request. The pull request's card names its
    // source and links to the forge.
    const chips = turn.locator("[data-slot=citation-chip]");
    await expect(chips).toHaveCount(2);
    await chips.nth(1).hover();
    await expect(page.getByText("history: #11 Pin the demo-web image")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open original" })).toHaveAttribute(
      "href",
      /example\.internal\/example\/infra\/pull\/11/,
    );
  });
});
