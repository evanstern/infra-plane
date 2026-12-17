// End-to-end walk of the agent runtime (specs/052-agent-runtime), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack configures a scripted `demo-agent` runtime (IP_AGENT_RUNTIME=fake). Its agent
// proposes a real plan through the gate for every task (the demo's default script is "plan"; the
// words "propose a plan" in the Check this VM task match the script's pattern too, so the walk
// reaches a plan either way), then pauses. The run service holds the run in input-required until an
// operator decides the plan, resumes the agent with the decision, and the run completes. Nothing
// here applies the plan: approving it is the decision the run waits for.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

/** The Run pill in the run page's header. */
const runPill = (page: Page) => page.locator("header [data-slot=status-badge]").first();

test.describe("agent runs", () => {
  test("Check this VM: start, follow, plan pause, approve, complete; inbox item meanwhile", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await signIn(page, "/estate/vms/9001");
    await expect(page.getByRole("heading", { name: "demo-web", level: 1 })).toBeVisible();

    // The item carries the "starts a run" mark and is enabled: the demo has a runtime. It sits in
    // the head's Actions menu (spec 142).
    await page.getByRole("button", { name: "Actions for demo-web" }).click();
    const check = page.getByRole("menuitem", { name: /Check this VM/ });
    await expect(check).toBeEnabled();
    await expect(page.locator("[data-slot=effect-mark][data-effect=run]")).toContainText(
      "starts a run",
    );
    await check.click();

    // It opens the run page; the agent reads, proposes a plan, and the run pauses on it.
    await page.waitForURL(/\/agents\/runs\/[^/]+$/);
    const runId = decodeURIComponent(page.url().split("/agents/runs/")[1] ?? "");
    await expect(page.getByRole("heading", { name: /^Check VM demo-web/, level: 1 })).toBeVisible();
    await expect(runPill(page)).toHaveText("input required", { timeout: 60_000 });
    // The brief says it waits; the plan it proposes is shown in place, with its buttons.
    await expect(page.locator("[data-slot=run-sentence]")).toContainText("waits for your approval");
    const waiting = page.locator("[data-slot=run-waiting]");
    await expect(waiting.getByRole("heading", { name: "It proposes this plan" })).toBeVisible();
    await expect(waiting.getByRole("button", { name: /^Approve and run/ })).toBeVisible();
    // A tool call is one line in words; it opens to its tool id.
    const call = page.locator("[data-slot=run-call]").first();
    await call.locator("summary").click();
    await expect(call.locator("[data-slot=run-call-body]")).toContainText("get_vm");
    await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();

    // The Automation page lists it, newest first, with its pill.
    await page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: /^Automation/ })
      .click();
    await expect(page).toHaveURL(/\/agents$/);
    const list = page.getByRole("list", { name: "Runs", exact: true });
    const row = list.getByRole("listitem").first();
    await expect(row).toContainText("Check VM demo-web");
    await expect(row.locator("[data-slot=status-badge]")).toHaveText("input required");

    // The paused run is an inbox item under This week, with the run and the plan one click away.
    await page.goto("/inbox");
    const item = page.locator(`a[href="/inbox/${encodeURIComponent(`run.waiting:${runId}`)}"]`);
    await expect(item).toBeVisible();
    await item.click();
    const evidence = page.getByRole("article", { name: /Run waits on plan approval/ });
    await expect(evidence.getByRole("region", { name: "The run" })).toBeVisible();
    await expect(evidence.getByRole("link", { name: "Open the run" }).first()).toBeVisible();

    // Approving the plan is the operator's decision; the agent cannot make it.
    await evidence.getByRole("link", { name: "Review the plan" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByLabel("Plan status: pending")).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();

    // The run resumes on its next poll and completes; the notice and Cancel are gone.
    await page.goto(`/agents/runs/${encodeURIComponent(runId)}`);
    await expect(runPill(page)).toHaveText("completed", { timeout: 60_000 });
    await expect(page.locator("[data-slot=run-waiting]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancel run" })).toHaveCount(0);
    // The finished brief's sentence is the agent's own words.
    await expect(page.locator("[data-slot=run-brief]")).toContainText(
      "the sentence above is its own words",
    );
  });

  test("Settings lists the demo runtime with its key prefix and no secret", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, "/settings?open=agent-runtimes");
    const list = page.getByRole("list", { name: "Agent runtimes" });
    await expect(list.getByRole("listitem").filter({ hasText: "demo-agent" })).toBeVisible();
    // The kind and the key prefix are in the runtime's Edit, not on its row.
    await list.getByRole("button", { name: "Edit demo-agent" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("fake");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByLabel("API key variable name")).toBeVisible();
  });
});

test.describe("agents page sections (spec 100)", () => {
  test("the four sections are tabs; deep links select one and focus its heading", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, "/agents");
    await expect(page.getByText("Runs, schedules, runbooks and reports")).toBeVisible();
    const tabs = page.getByRole("tablist", { name: "Automation sections" });
    await expect(tabs.getByRole("tab", { name: "Runs" })).toHaveAttribute("aria-selected", "true");
    await tabs.getByRole("tab", { name: "Reports" }).click();
    await expect(page).toHaveURL(/\/agents#reports$/);
    await expect(page.getByRole("heading", { name: "Reports", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Schedules", level: 2 })).toBeHidden();
    await tabs.getByRole("tab", { name: "Schedules" }).click();
    await expect(page.getByRole("heading", { name: "Schedules", level: 2 })).toBeVisible();

    await page.goto("/agents?new=schedule");
    await expect(page.getByRole("form", { name: "New schedule" })).toBeVisible();
    await page.goto("/agents#schedules");
    await expect(page.getByRole("heading", { name: "Schedules", level: 2 })).toBeFocused();
    await page.goto("/agents#runbooks");
    await expect(page.getByRole("heading", { name: "Runbooks", level: 2 })).toBeFocused();
  });

  test("the Automation link in the top bar is described", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, "/inbox");
    await expect(
      page
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("link", { name: "Automation" }),
    ).toHaveAccessibleDescription("Runs, schedules, runbooks and reports");
  });
});
