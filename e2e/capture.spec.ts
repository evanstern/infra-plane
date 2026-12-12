// End-to-end walk of knowledge capture (specs/072-knowledge-capture), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake sources (IP_LLM_KIND=fake, IP_FAKE_SOURCE=true),
// which wire an in-memory knowledge store and a fake forge with the placeholder repository
// `example/infra` and its demo runbook `runbooks/demo-web.md`. Three flows: capture a lesson
// (confirm, the settled line, Undo), open a runbook-change draft pull request (the diff is shown,
// the settled line links the pull request), and open a research item from an abstained answer and
// find it in the Inbox. CI only.
import { expect, type Page, test } from "@playwright/test";

const ANSWERED = "Which VMs are running on node-a, and where is the backup runbook?";
const ABSTAINED = "What is the warranty on the coffee machine?";

async function ask(page: Page, question: string): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/ask");
  await expect(page.getByRole("heading", { name: "Ask", exact: true })).toBeVisible();
  await page.getByLabel("Ask a question").fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.waitForURL(/\/ask\/.+/);
}

const turn = (page: Page) => page.locator("[data-slot=turn]").first();
const done = (page: Page) =>
  expect(turn(page)).toHaveAttribute("data-status", "done", { timeout: 40_000 });

const capture = (page: Page) => page.locator("[data-slot=capture]");

async function openCapture(page: Page, kind: "Lesson" | "Decision" | "Runbook change") {
  await done(page);
  await capture(page).getByRole("button", { name: "Capture" }).click();
  await page.getByRole("menuitem", { name: kind }).click();
}

test.describe("knowledge capture", () => {
  test.setTimeout(120_000);

  test("captures a lesson: review, confirm, settled line, Undo", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ask(page, ANSWERED);
    await openCapture(page, "Lesson");

    const editor = page.getByRole("form", { name: /Edit the lesson draft/ });
    await expect(editor).toBeVisible();
    await expect(editor.getByLabel("Title")).toHaveValue(/^Lesson: /);
    await editor.getByLabel("Title").fill("Restores run on node-a");
    await editor.getByRole("button", { name: "Review" }).click();

    // The confirmation shows the exact entry; nothing is written until Confirm.
    const confirmation = capture(page).locator("[data-slot=confirmation]");
    await expect(confirmation.locator("[data-slot=confirmation-entry]")).toContainText(
      "Restores run on node-a",
    );
    await expect(confirmation).toContainText("Undo within 15 minutes");
    await confirmation.getByRole("button", { name: "Confirm" }).click();

    const settled = confirmation.locator("[data-slot=confirmation-settled]");
    await expect(settled).toContainText("wrote:");
    await expect(settled.locator("[data-slot=confirmation-urn]")).toContainText(
      /^urn:infra-plane:lesson:/,
    );
    await settled.getByRole("button", { name: "Undo" }).click();
    await expect(confirmation.locator("[data-slot=confirmation-settled]")).toContainText("undid:");
    await expect(confirmation.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });

  test("opens a runbook-change draft pull request on the fake forge", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ask(page, ANSWERED);
    await openCapture(page, "Runbook change");

    const picker = page.getByRole("form", { name: "Choose the runbook file" });
    await picker.getByLabel("Repository").selectOption("example/infra");
    await picker.getByLabel("File path").fill("runbooks/demo-web.md");
    await picker.getByRole("button", { name: "Draft the change" }).click();

    const editor = page.getByRole("form", { name: /Edit the runbook change draft/ });
    await expect(editor).toContainText("replaces the file as it is now");
    await expect(editor.getByLabel("New content of the file")).toContainText("Backup runbook");
    await editor.getByRole("button", { name: "Review" }).click();

    // The diff of the file and the note that closing the pull request is done on the forge.
    const confirmation = capture(page).locator("[data-slot=confirmation]");
    await expect(confirmation.locator("[data-slot=confirmation-diff]")).toBeVisible();
    await expect(confirmation).toContainText("close the pull request on the forge");
    await confirmation.getByRole("button", { name: "Confirm" }).click();

    const link = confirmation.locator("a[data-slot=confirmation-link]");
    await expect(link).toHaveAttribute(
      "href",
      /forge\.example\.internal\/example\/infra\/pull\/\d+$/,
    );
    await expect(confirmation.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });

  test("opens a research item from an abstained answer and finds it in the Inbox", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ask(page, ABSTAINED);
    await expect(page.locator("[data-slot=abstain]")).toContainText("No answer.");
    // An abstained answer offers no Capture menu, only the research item.
    await expect(capture(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Open a research item" }).click();
    await expect(page.getByRole("link", { name: "See it in the inbox" })).toBeVisible();

    await page.goto("/inbox");
    const row = page.getByRole("link", { name: /Research: What is the warranty on the coffee/ });
    await expect(row.first()).toBeVisible();
    await row.first().click();
    const body = page.locator("[data-slot=research-open]");
    await expect(body).toContainText(ABSTAINED);
    await expect(body).toContainText("No source supports an answer to this question.");
    await expect(body.getByRole("link", { name: "Open the conversation" })).toBeVisible();
  });

  test("on a narrow screen the Capture menu and editor fit", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ask(page, ANSWERED);
    await openCapture(page, "Decision");
    await expect(page.getByRole("form", { name: /Edit the decision draft/ })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
