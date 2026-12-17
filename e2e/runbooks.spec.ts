// End-to-end walk of specs/118-executable-runbooks (SC8), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// From the Docs tab of the stopped VM demo-off (9004) it runs the demo runbook "Runbook: snapshot a
// VM": two read steps, one write step that proposes a plan (a snapshot, which leaves the VM
// stopped and on node-b), one host command ("uptime" on the VM, through the fake host command
// adapter) whose plan shows in the step and is approved and run there (spec 153, ADR-0132),
// and one block that cannot run. The snapshot name is unique per run, so a
// second walk on the same stack does not collide. CI only; not run locally.
import { expect, type Page, test } from "@playwright/test";
import { clickMoreTab } from "./entity-more";

const TITLE = "Runbook: snapshot a VM";
const SNAPSHOT = `e2e-rb-${Date.now().toString(36)}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const step = (page: Page, n: number) => page.locator("[data-slot=runbook-step]").nth(n);
// A step is one line; this opens it in place (a step the run waits on is open already).
const openStep = async (page: Page, n: number) => {
  const toggle = step(page, n).getByRole("button").first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
};

test.describe("runbooks walk", () => {
  test("run the demo runbook from a VM's Docs tab to a finished run", async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page, "/estate/vms/9004");

    // The Docs tab lists the runbook with a Run action.
    await clickMoreTab(page, "Docs");
    const list = page.getByRole("list", { name: "Runbooks" });
    await expect(list.getByRole("link", { name: TITLE })).toBeVisible();

    // Run asks for the parameters, with `entity` already filled.
    await list.getByRole("button", { name: `Run ${TITLE}` }).click();
    const form = page.getByRole("form", { name: "Run runbook" });
    await expect(form.getByLabel("entity")).toHaveValue("vm:9004");
    await form.getByLabel("snapshot").fill(SNAPSHOT);
    await form.getByRole("button", { name: "Start run" }).click();

    // The run page: four runnable steps and the one that cannot run, one line each.
    await expect(page).toHaveURL(/\/agents\/runbooks\/.+\?run=/);
    await expect(page.getByRole("heading", { name: TITLE, level: 1 })).toBeVisible();
    await expect(page.locator("[data-slot=runbook-step]")).toHaveCount(5);
    await openStep(page, 4);
    await expect(step(page, 4)).toContainText("This step cannot run");
    await openStep(page, 3);
    await expect(step(page, 3).locator("[data-slot=command-text]")).toContainText("uptime");

    // The reads ran on their own and the run stopped before the write; there is no button to run
    // a step or to run to the next write.
    await expect(page.locator("[data-slot=run-band]")).toContainText(
      "Step 3 of 5 is waiting for you",
    );
    await expect(step(page, 0)).toHaveAttribute("data-state", "succeeded");
    await expect(step(page, 1)).toHaveAttribute("data-state", "succeeded");
    await expect(step(page, 2)).toHaveAttribute("data-state", "pending");
    await expect(page.getByRole("button", { name: /^Run step|Run to next write/ })).toHaveCount(0);

    // The write's plan shows in the step without a press. Approve and run proposes, approves and
    // applies it in place, with no visit to the plan page.
    await expect(step(page, 2).locator("[data-slot=step-plan]")).toContainText("snapshot.create");
    await expect(step(page, 2)).toHaveAttribute("data-state", "pending");
    await step(page, 2).getByRole("button", { name: "Approve and run" }).click();
    await expect(step(page, 2)).toHaveAttribute("data-state", "succeeded", { timeout: 40_000 });

    // The host command shows its host, account and exact text; Approve only stops after approval.
    const plan = step(page, 3).locator("[data-slot=step-plan]");
    await expect(plan).toContainText("uptime");
    await expect(plan).toContainText("vm:9004");
    await step(page, 3).getByRole("button", { name: "Approve only" }).click();
    await expect(step(page, 3)).toContainText("Approved. Nothing has run yet.");
    await expect(step(page, 3)).toHaveAttribute("data-state", "waiting-plan");
    // The step links to the command's plan page once the plan exists; keep the link for after the run.
    const planHref = await step(page, 3)
      .getByRole("link", { name: "Open the plan page" })
      .getAttribute("href");
    expect(planHref).toMatch(/\/plans\/[^/]+$/);
    await step(page, 3).getByRole("button", { name: "Run now" }).click();

    // The run shows the exit code and the output in the step, and is finished.
    await expect(step(page, 3)).toHaveAttribute("data-state", "succeeded", { timeout: 40_000 });
    await openStep(page, 3);
    await expect(step(page, 3).locator("[data-slot=exit-code]")).toContainText("0");
    // The output opens in the step by itself once the command has run.
    await expect(step(page, 3).getByRole("button", { name: /Output/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(step(page, 3).locator("[data-slot=output-stdout]")).toContainText("load average");
    await expect(page.locator("[data-slot=run-band]")).toContainText("Run finished");

    // The command's plan page shows the same output with its step: stdout, stderr and the exit code.
    const runUrl = page.url();
    await page.goto(planHref as string);
    await page.waitForURL(/\/plans\/[^/]+$/);
    await page.getByRole("button", { name: /Run the command on the host/ }).click();
    const hostOutput = page.locator("[data-slot=host-output]");
    await expect(hostOutput.locator("[data-slot=exit-code]")).toHaveText("exit code 0");
    await expect(hostOutput.locator("[data-stream=stdout]")).toContainText("load average");
    await expect(hostOutput.locator("[data-stream=stderr]")).toBeVisible();
    await page.goto(runUrl);

    // The Timeline shows the run as one item.
    await page.goto("/timeline?kind=runbook.run");
    await expect(
      page.getByText("Finished a run of runbook Runbook: snapshot a VM").first(),
    ).toBeVisible();

    // The Automation page lists the runbook with its last run.
    await page.goto("/agents#runbooks");
    const rows = page.getByRole("list", { name: "Runbooks" });
    await expect(rows.getByRole("listitem").filter({ hasText: TITLE })).not.toContainText("never");
  });

  // Spec 154, ADR-0131: the start offers to approve both commands at once.
  test("approve a run's two commands once, then run them to the end", async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page, "/agents#runbooks");
    await page.goto(`/agents/runbooks/${encodeURIComponent("docs:runbook-check-disk")}`);
    await expect(
      page.getByRole("heading", { name: "Runbook: check a VM's disk and uptime", level: 1 }),
    ).toBeVisible();

    // Two commands offer the choice at the start; the first is chosen.
    const choice = page.getByRole("group", { name: "How to approve the commands" });
    await expect(choice.getByRole("radio", { name: "Ask me at each command" })).toBeChecked();
    await choice.getByRole("radio", { name: "Show me both commands now and approve once" }).check();
    await page.getByRole("button", { name: "Start the run" }).click();
    const form = page.getByRole("form", { name: "Run runbook" });
    await form.getByLabel("entity").fill("vm:9004");
    await form.getByRole("button", { name: "Start run" }).click();

    // Both commands show in full before anything runs.
    const offer = page.getByRole("region", { name: "Approve the commands" });
    await expect(offer).toContainText("df -h");
    await expect(offer).toContainText("uptime");
    await expect(offer).toContainText("vm:9004");
    await expect(step(page, 0)).toHaveAttribute("data-state", "pending");
    await offer.getByRole("button", { name: "Approve these 2 commands" }).click();
    await expect(page.locator("[data-slot=run-band]")).toContainText(
      "You approved the 2 commands at",
    );
    await expect(step(page, 0)).toHaveAttribute("data-state", "pending");

    // One press runs both, each through its own plan, with no further approval.
    await page.getByRole("button", { name: "Run the approved commands" }).click();
    await expect(step(page, 0)).toHaveAttribute("data-state", "succeeded", { timeout: 60_000 });
    await expect(step(page, 1)).toHaveAttribute("data-state", "succeeded", { timeout: 60_000 });
    await expect(page.locator("[data-slot=run-band]")).toContainText("Run finished");
    await openStep(page, 1);
    await expect(step(page, 1)).toContainText("Approved with the run");
    await expect(step(page, 1).locator("[data-slot=output-stdout]")).toContainText("load average");
  });
});
