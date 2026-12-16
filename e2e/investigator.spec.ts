// End-to-end walk of the investigator agent (specs/053-investigator), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack configures a scripted `demo-investigator` runtime next to `demo-agent`
// (IP_AGENT_RUNTIME=fake). On a down check the operator presses Investigate; the scripted agent
// looks for a runbook (the demo document source holds one), loads it, records a hypothesis, proposes
// a plan for the check's VM through the gate, and the run pauses on it. Nothing here applies a
// change except the operator's own Approve, the decision the run waits for.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

/** The Run pill in the run page's header. */
const runPill = (page: Page) => page.locator("header [data-slot=status-badge]").first();

const DOWN_ITEM = "check.down:demo-checks:demo_cache";

test.describe("investigator", () => {
  test("Investigate a down check: run kind, runbook loaded, hypothesis, tool rows, proposed plan", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await signIn(page, `/inbox/${encodeURIComponent(DOWN_ITEM)}`);

    // The item offers Investigate with the "starts a run" mark; the demo has an investigator.
    const evidence = page.getByRole("article", { name: /is down/ });
    const investigate = evidence.getByRole("button", { name: "Investigate" });
    await expect(investigate).toBeEnabled();
    await expect(evidence.locator("[data-slot=effect-mark][data-effect=run]")).toContainText(
      "starts a run",
    );
    await investigate.click();

    // It opens the run page: kind Investigation, and the subject links back to the item.
    await page.waitForURL(/\/agents\/runs\/[^/]+$/);
    const runId = decodeURIComponent(page.url().split("/agents/runs/")[1] ?? "");
    await expect(page.getByRole("heading", { name: "Agent run", level: 1 })).toBeVisible();
    await expect(page.locator("[data-slot=run-kind]")).toHaveText("Investigation");
    await expect(page.locator("[data-slot=run-subject] a")).toHaveAttribute(
      "href",
      `/inbox/${encodeURIComponent(DOWN_ITEM)}`,
    );

    // The agent loads the demo runbook, records a hypothesis, and proposes a plan; the run pauses.
    await expect(runPill(page)).toHaveText("input required", { timeout: 60_000 });
    await expect(page.locator("[data-slot=runbook-loaded]").first()).toContainText(
      "Runbook loaded:",
    );
    await expect(page.locator("[data-slot=runbook-loaded]").first()).toContainText(/runbook/i);
    const hypotheses = page
      .getByRole("list", { name: "Hypotheses" })
      .locator("[data-slot=hypothesis]");
    await expect(hypotheses.first()).toBeVisible();
    await expect(hypotheses.first().locator("[data-slot=status-badge]")).toHaveText("supported");

    // Every tool call is a row.
    const tools = page.locator("[data-slot=tool-row]");
    await expect(tools.filter({ hasText: "find_runbook" }).first()).toBeVisible();
    await expect(tools.filter({ hasText: "get_document" }).first()).toBeVisible();
    await expect(tools.filter({ hasText: "report_hypothesis" }).first()).toBeVisible();
    // Text from documents and logs is labelled as coming from an outside source.
    await expect(page.locator("[data-slot=untrusted-label]").first()).toContainText(
      "outside source",
    );

    // The check's VM yields a plan the run waits on; only the operator approves it.
    await expect(page.locator("[data-slot=run-waiting]")).toContainText(
      "waits on approval of the plan",
    );
    await expect(page.getByRole("heading", { name: /^Proposed plan/ })).toBeVisible();

    // The Automation page lists it with its kind.
    await page.goto("/agents");
    const row = page.getByRole("list", { name: "Runs" }).getByRole("listitem").first();
    await expect(row.locator("[data-slot=run-fact]")).toContainText("Investigation");

    // Approve the plan, and the run completes, as in the 052 walk.
    await page.goto(`/agents/runs/${encodeURIComponent(runId)}`);
    await page
      .locator("[data-slot=run-waiting]")
      .getByRole("link", { name: "Review the plan" })
      .click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.goto(`/agents/runs/${encodeURIComponent(runId)}`);
    await expect(runPill(page)).toHaveText("completed", { timeout: 60_000 });
  });

  test("Settings shows the role of each demo runtime and offers the choice when adding", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, "/settings?open=agent-runtimes");
    const list = page.getByRole("list", { name: "Agent runtimes" });
    // The role is in the runtime's Edit, not on its row.
    for (const [name, role] of [
      ["demo-agent", "General"],
      ["demo-investigator", "Investigator"],
    ] as const) {
      await list.getByRole("button", { name: `Edit ${name}` }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator("[data-slot=runtime-role]")).toHaveText(role);
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
    }
    const role = page.locator("#agent-runtimes").getByLabel("Role", { exact: true });
    await expect(role.locator("option")).toHaveText(["General", "Investigator"]);
  });
});
