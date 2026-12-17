// End-to-end walk of specs/007-cited-qa/quickstart.md section 1, in both themes, against the demo
// stack (fake model, scripted document source "docs", live hypervisor source):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";

const run = promisify(execFile);
const URL = "http://localhost:8080";
const Q1 = "Which VMs are running on node-a, and where is the backup runbook?";

/** Run scripts/demo-qa.mjs: change the fake document source out of band. */
const demoQa = (...args: string[]) => run("node", ["scripts/demo-qa.mjs", ...args]);

async function ask(page: Page, label: string, question: string): Promise<void> {
  await page.getByLabel(label).fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
}

const turn = (page: Page, n: number) => page.locator("[data-slot=turn]").nth(n);
const done = (page: Page, n: number) =>
  expect(turn(page, n)).toHaveAttribute("data-status", "done", { timeout: 40_000 });

/** Every chip leaves "checking" and ends "supported" within 60 seconds (quickstart step 3). */
async function expectAllSupported(page: Page, n: number, count: number): Promise<void> {
  const chips = turn(page, n).locator("[data-slot=citation-chip]");
  await expect(chips).toHaveCount(count);
  await expect(
    turn(page, n).locator("[data-slot=citation-chip][data-state=supported]"),
  ).toHaveCount(count, { timeout: 60_000 });
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`cited Q&A walk, ${theme} theme`, () => {
    test.setTimeout(240_000);

    test.beforeEach(async ({ page }) => {
      await demoQa("up", "docs");
      await page.addInitScript((choice) => localStorage.setItem("ip-theme", choice), theme);
    });
    test.afterEach(async () => {
      await demoQa("up", "docs");
    });

    test("asks, follows up, goes stale, abstains, degrades, reviews, and answers an agent", async ({
      page,
    }) => {
      // Steps 2 and 3: sentences with chips, each settling to supported.
      await page.goto("/auth/sign-in?returnTo=/ask");
      await expect(page.getByRole("heading", { name: "Ask", exact: true })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await ask(page, "Ask a question", Q1);
      await page.waitForURL(/\/ask\/.+/);
      const conversationUrl = page.url();
      await expect(turn(page, 0).locator("[data-slot=sentence]").first()).toBeVisible();
      await done(page, 0);
      await expect(turn(page, 0).locator("[data-slot=sentence]")).toHaveCount(2);
      await expectAllSupported(page, 0, 2);
      await expect(turn(page, 0)).toContainText("demo-web and demo-db are running on node-a");
      await expect(page.locator("[data-slot=sources-searched]")).toContainText(
        /docs, history, notes \(personal\), hypervisor.*memory/,
      );

      // The live chip says "as of"; step 4: the document chip's card shows its provenance.
      const chips = turn(page, 0).locator("[data-slot=citation-chip]");
      await chips.nth(0).hover();
      await expect(page.getByText("as of ", { exact: false }).first()).toBeVisible();
      await page.mouse.move(0, 0);
      const docHandle = ((await chips.nth(1).textContent()) ?? "").match(/^S\d+/)?.[0] ?? "";
      expect(docHandle).toMatch(/^S\d+$/);
      await chips.nth(1).hover();
      await expect(page.getByText("Source", { exact: true })).toBeVisible();
      await expect(page.getByText("Version", { exact: true })).toBeVisible();
      await expect(page.getByText("Last updated", { exact: true })).toBeVisible();
      await expect(page.getByText("docs: Backup runbook")).toBeVisible();
      await expect(page.getByRole("link", { name: "Open original" })).toHaveAttribute(
        "href",
        /example\.internal\/docs\/runbooks\/demo-web/,
      );
      await page.mouse.move(0, 0);

      // Step 5: the follow-up stays in the conversation and cites the earlier handle. Spec 021
      // FR-004: the document chunk is not re-added under a second handle, so a new handle is not
      // required; any new handle must continue the numbering above the earlier turn's handles.
      await ask(page, "Ask a follow-up", "Is that runbook current?");
      await expect(page.locator("[data-slot=turn]")).toHaveCount(2);
      expect(page.url()).toBe(conversationUrl);
      await done(page, 1);
      const followUp = turn(page, 1).locator("[data-slot=citation-chip]");
      const handles = (await followUp.allTextContents()).map((t) => t.match(/^S(\d+)/)?.[1] ?? "");
      expect(handles.map((h) => `S${h}`)).toContain(docHandle);
      const earlierHandles = (await chips.allTextContents()).map((t) =>
        Number(t.match(/^S(\d+)/)?.[1]),
      );
      const earlierMax = Math.max(...earlierHandles);
      const newHandles = handles.map(Number).filter((h) => !earlierHandles.includes(h));
      expect(newHandles.every((h) => h > earlierMax)).toBe(true);
      // The runbook is not re-added under a new number: the follow-up cites only the carried handle.
      expect([...new Set(handles.map((h) => `S${h}`))]).toEqual([docHandle]);
      await expectAllSupported(page, 1, handles.length);

      // Step 6: advance the runbook; reopening shows the stale note with both versions.
      await demoQa("bump-version", "runbook");
      await page.goto(conversationUrl);
      await expect(page.locator("[data-slot=turn]")).toHaveCount(2);
      await turn(page, 0).locator("[data-slot=citation-chip]").nth(1).hover();
      await expect(page.locator("[data-slot=stale-note]")).toContainText(/v\d+ then, v\d+ now/);
      await page.mouse.move(0, 0);

      // Step 7: abstain, naming the sources searched.
      await page.goto("/ask");
      await ask(page, "Ask a question", "What is the warranty on the coffee machine?");
      await page.waitForURL(/\/ask\/.+/);
      await expect(page.locator("[data-slot=abstain]")).toContainText("No answer.");
      await expect(page.locator("[data-slot=sources-searched]")).toContainText(
        /docs, history, notes \(personal\), hypervisor.*memory/,
      );

      // Step 8: a slow document source is named as timed out; the live answer still comes.
      await demoQa("slow", "docs");
      await page.goto("/ask");
      await ask(page, "Ask a question", Q1);
      await page.waitForURL(/\/ask\/.+/);
      // docs is an engine (spec 082 D12): named under "Not searched" with its reason, as a link.
      await expect(page.locator("[data-slot=sources-not-searched]")).toContainText(
        "docs (did not answer in time)",
        { timeout: 30_000 },
      );
      await done(page, 0);
      await expect(turn(page, 0)).toContainText("demo-web and demo-db are running on node-a");
      await demoQa("up", "docs");

      // Step 9: the conversation list and the final citation states of every turn.
      await page.goto("/conversations");
      await expect(page.getByRole("link", { name: Q1 }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: "What is the warranty" }).first()).toBeVisible();
      await page.getByRole("link", { name: Q1 }).last().click();
      await expect(page.locator("[data-slot=turn]")).toHaveCount(2);
      await expect(
        page.locator("[data-slot=citation-chip][data-state=supported]").first(),
      ).toBeVisible();

      // Step 10: an agent asks over MCP; the audit log records qa.ask for the agent key.
      await page.goto("/agent-keys");
      const keys = page.locator("#agent-keys");
      const keyName = `e2e-qa-${theme}-${Date.now()}`;
      await keys.getByLabel("Name", { exact: true }).fill(keyName);
      await keys.getByLabel("Tier", { exact: true }).selectOption("reversible");
      await page.getByRole("button", { name: "Create key" }).click();
      await expect(page.getByText(`Key created: ${keyName}`)).toBeVisible();
      const key = (await keys.locator("code").first().textContent())?.trim() ?? "";
      const { stdout } = await run(
        "node",
        [
          "scripts/demo-mcp.mjs",
          "ask_question",
          JSON.stringify({ question: "Which VMs are stopped?" }),
        ],
        { env: { ...process.env, IP_AGENT_KEY: key, IP_URL: URL } },
      );
      expect(stdout).toMatch(/\[S\d+\]/);
      expect(stdout).toContain("demo-off");
      await page.goto("/audit");
      await expect(page.getByText("qa.ask").first()).toBeVisible();
    });
  });
}
