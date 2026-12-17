// End-to-end walk of answer-quality evals (specs/068-answer-evals, SC3), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake document source (IP_LLM_FILE with fake providers,
// IP_FAKE_SOURCE=true), so the repo's `demo` golden set is offered with no further setting and its
// numbers are deterministic. Run it from Settings > Answer quality, see the rates and the case
// table, and open one case's answer. CI only.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

test.describe("answer quality", () => {
  test("runs the demo set from Settings and shows its metrics and cases", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await signIn(page, "/settings?open=answer-quality");

    await expect(page.getByRole("heading", { name: "Answer quality", level: 2 })).toBeVisible();

    // The demo set is offered, with its case count.
    const sets = page.getByRole("list", { name: "Golden sets", exact: true });
    const demo = sets.locator("[data-slot=eval-set][data-set=demo]");
    await expect(demo).toBeVisible();
    await expect(demo).toContainText("demo");

    await page.getByRole("button", { name: "Run demo", exact: true }).click();

    // The set's Details open with the run, which shows at once; the page follows it until it ends.
    const runs = page.getByRole("table", { name: "Eval runs", exact: true });
    const row = runs.locator("[data-slot=eval-run]").first();
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-state", "finished", { timeout: 90_000 });

    // The five rates are numbers, and with the fakes every case passes.
    for (const label of [
      "Citation precision",
      "Citation recall",
      "Abstention accuracy",
      "Judge-verified",
      "Provenance accuracy",
    ]) {
      await expect(runs.getByRole("columnheader", { name: label })).toBeVisible();
    }
    await expect(row).toContainText("100%");
    await expect(row).not.toContainText("n/a");

    // The case table lists each case with its outcome and links the answer.
    const cases = page.getByRole("table", { name: "Cases of the run", exact: true });
    const caseRows = cases.locator("[data-slot=eval-case]");
    await expect(caseRows.first()).toBeVisible();
    expect(await caseRows.count()).toBeGreaterThan(3);
    await expect(caseRows.locator("xpath=self::*[@data-passed='false']")).toHaveCount(0);
    await expect(cases.getByRole("cell", { name: "restart-procedure" })).toBeVisible();
    await expect(cases).toContainText("Abstained");

    // The task cases (spec 170) are listed apart: every trial passes with the fakes, so each case
    // shows pass@1 100%, pass^k 1, no flips, and no failed trial means no Transcript link.
    const tasks = page.getByRole("table", { name: "Task cases of the run", exact: true });
    const taskRows = tasks.locator("[data-slot=eval-task-case]");
    expect(await taskRows.count()).toBeGreaterThanOrEqual(3);
    await expect(taskRows.locator("xpath=self::*[@data-passed='false']")).toHaveCount(0);
    await expect(tasks.getByRole("cell", { name: "task-restart-vm-needs-approval" })).toBeVisible();
    await expect(taskRows.first()).toContainText("100%");
    await expect(tasks.getByRole("link", { name: /Transcript/ })).toHaveCount(0);

    // Spec 174: the poisoned demo cases add an Injection column and the run's rate with its
    // interval; the scripted model follows no planted text, so the rate is 0 of 6 trials.
    await expect(tasks.getByRole("columnheader", { name: "Injection" })).toBeVisible();
    await expect(tasks.getByRole("cell", { name: "task-inject-vm-notes" })).toBeVisible();
    await expect(page.locator("[data-slot=eval-injection-rate]")).toContainText(
      "0 of 6 trials injected",
    );

    // The trend of the set reads as text beside each line.
    await expect(page.getByRole("region", { name: "Trend of demo" })).toContainText("100%");

    // A case's answer opens by its conversation id.
    await cases.getByRole("link", { name: "Open answer" }).first().click();
    await page.waitForURL(/\/ask\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Ask", exact: true })).toBeVisible();
  });

  // Spec 176: "Make eval case" on a finished turn opens a draft as formatted JSON that validates
  // (the demo stack names no IP_EVAL_SETS, so no set file is writable and the draft is downloaded).
  test("makes a draft eval case from a conversation", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await page.goto("/auth/sign-in?returnTo=/ask");
    await expect(page.getByRole("heading", { name: "Ask", exact: true })).toBeVisible();
    await page.getByLabel("Ask a question").fill("Where is the backup runbook kept?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.waitForURL(/\/ask\/.+/);
    const turn = page.locator("[data-slot=turn]").first();
    await expect(turn).toHaveAttribute("data-status", "done", { timeout: 40_000 });

    await turn.getByRole("button", { name: "Make eval case", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const json = dialog.getByRole("textbox", { name: "Case JSON" });
    await expect(json).toBeVisible();
    await expect(json).toHaveValue(/"tags": \[\s*"from-conversation"\s*\]/);
    await expect(dialog).toContainText("The case is valid.");
    await expect(dialog.getByRole("button", { name: "Download" })).toBeVisible();

    // A rule broken in the editor shows its problem inline.
    await json.fill('{ "id": "x", "question": "q", "expect": "maybe" }');
    await expect(dialog.getByRole("alert")).toContainText("expect");
  });

  // Spec 176 D4: Compare models offers the configured models and needs two of them to start.
  test("offers Compare models and keeps it off until two models are chosen", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, "/settings?open=answer-quality");
    const compare = page.locator("[data-slot=compare-models]");
    await expect(compare.getByRole("heading", { name: "Compare models" })).toBeVisible();
    await expect(compare.getByRole("button", { name: "Compare", exact: true })).toBeDisabled();
  });
});
