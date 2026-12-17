// End-to-end walk of "Check this VM" on the Paperclip runtime (specs/079-more-agent-runtimes),
// against a demo stack started with the Paperclip override:
//   docker compose -f deploy/compose.demo.yaml -f deploy/compose.paperclip.yaml up -d --build --wait
// The app starts a fixture Paperclip on a loopback port (IP_PAPERCLIP_FIXTURE_PORT); the adapter
// creates one issue, the fixture's agent comments on it and marks it done, and the run completes.
// On the default (fake-runtime) stack this spec skips itself.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const runPill = (page: Page) => page.locator("header [data-slot=status-badge]").first();

/** True when the stack's configured runtime is Paperclip. */
async function onPaperclipStack(page: Page): Promise<boolean> {
  const res = await page.request.get("/api/agents/runtimes");
  if (!res.ok()) return false;
  const body = (await res.json()) as { runtimes: { kind: string; revokedAt: string | null }[] };
  return body.runtimes.some((r) => r.kind === "paperclip" && r.revokedAt === null);
}

test.describe("agent runs on Paperclip", () => {
  test("Check this VM: one issue, comments as messages, completed", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await signIn(page, "/estate/vms/9001");
    test.skip(!(await onPaperclipStack(page)), "the stack's runtime is not Paperclip");
    await expect(page.getByRole("heading", { name: "demo-web", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Actions for demo-web" }).click();
    await page.getByRole("menuitem", { name: /Check this VM/ }).click();
    await page.waitForURL(/\/agents\/runs\/[^/]+$/);
    await expect(page.getByRole("heading", { name: /^Check VM demo-web/, level: 1 })).toBeVisible();

    // About this run names the runtime and shows the issue's address as text, not a link.
    await page.getByRole("tab", { name: "About this run" }).click();
    await expect(page.locator("[data-slot=run-runtime]")).toHaveText(
      "· runtime of kind paperclip",
    );
    const issueUrl = page.locator("[data-slot=run-issue-url]");
    await expect(issueUrl).toContainText("http://127.0.0.1:9509/issues/issue-");
    await expect(issueUrl.locator("a")).toHaveCount(0);

    // The issue's comments are the run's messages; the fixture marks the issue done.
    await expect(runPill(page)).toHaveText("completed", { timeout: 60_000 });
    await page.getByRole("tab", { name: /What it did/ }).click();
    const events = page.getByRole("list", { name: "Run events" });
    await expect(events).toContainText("Reading the state of vm:9001 through MCP.");
    await expect(events).toContainText("nothing needs a change");
    await expect(page.getByRole("button", { name: "Cancel run" })).toHaveCount(0);

    // The Automation page lists exactly this one run.
    await page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: /^Automation/ })
      .click();
    const list = page.getByRole("list", { name: "Runs", exact: true });
    const row = list.getByRole("listitem").first();
    await expect(row).toContainText("Check VM demo-web");
    await expect(row.locator("[data-slot=status-badge]")).toHaveText("completed");
  });

  test("Settings shows the Paperclip runtime, its capabilities and a passing Check", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, "/settings?open=agent-runtimes");
    test.skip(!(await onPaperclipStack(page)), "the stack's runtime is not Paperclip");
    const list = page.getByRole("list", { name: "Agent runtimes" });
    const row = list.getByRole("listitem").filter({ hasText: "paperclip" });
    await row.getByRole("button", { name: "Check paperclip" }).click();
    await expect(page.getByLabel("Check result for paperclip")).toHaveText("Reachable");
    // The capabilities and the key's variable name are in the runtime's Edit.
    await row.getByRole("button", { name: "Edit paperclip" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("polls events, cancel, resume");
    // The key's value is never on the page; only the name of its variable.
    await expect(dialog).toContainText("IP_PAPERCLIP_API_KEY");
    await expect(page.locator("body")).not.toContainText("demo-only-paperclip-key");
  });
});
