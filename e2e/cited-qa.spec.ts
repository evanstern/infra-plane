// A two-turn cited conversation in the browser (specs/007-cited-qa, US1).
// Needs a demo stack that runs the fake LLM and a fake context source:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// with IP_LLM_KIND=fake and a demo context source configured. The stack in this repo does not yet
// wire these in (the demo wiring is a later task), so the test runs only when IP_E2E_QA=1.
import { expect, test } from "@playwright/test";

test.skip(process.env.IP_E2E_QA !== "1", "set IP_E2E_QA=1 against a stack with the fake LLM");

test("a two-turn conversation streams cited sentences and settles each chip", async ({ page }) => {
  await page.goto("/auth/sign-in?returnTo=/ask");
  await expect(page.getByRole("heading", { name: "Ask" })).toBeVisible();

  await page.getByLabel("Ask a question").fill("How do I restart demo-web?");
  await page.getByRole("button", { name: "Ask" }).click();
  await page.waitForURL(/\/ask\/.+/);
  const conversationUrl = page.url();

  const chips = page.locator("[data-slot=citation-chip]");
  await expect(chips.first()).toBeVisible();
  // Every chip leaves "checking" once the judge ends, without a reload.
  await expect(page.locator("[data-slot=turn]").first()).toHaveAttribute("data-status", "done", {
    timeout: 40_000,
  });
  await expect(page.locator("[data-slot=citation-chip][data-state=checking]")).toHaveCount(0);

  await chips.first().hover();
  await expect(page.getByText("Source", { exact: true })).toBeVisible();
  await expect(page.getByText("Version", { exact: true })).toBeVisible();

  // The follow-up stays in the same conversation.
  await page.getByLabel("Ask a follow-up").fill("And what if it does not come back?");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.locator("[data-slot=turn]")).toHaveCount(2);
  expect(page.url()).toBe(conversationUrl);
  await expect(page.locator("[data-slot=turn]").nth(1)).toHaveAttribute("data-status", "done", {
    timeout: 40_000,
  });
});
