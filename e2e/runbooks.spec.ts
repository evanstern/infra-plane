// End-to-end walk of specs/118-executable-runbooks (SC8), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// From the Docs tab of the stopped VM demo-off (9004) it runs the demo runbook "Runbook: snapshot a
// VM": two read steps, one write step that proposes a plan (a snapshot, which leaves the VM
// stopped and on node-b), one host command ("uptime" on the VM, through the fake host command
// adapter) that is previewed, proposed as a plan, approved and applied like any write (spec 119),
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

    // The write previews first; confirming proposes the plan and the step waits for it.
    await step(page, 2).getByRole("button", { name: "Review this step" }).click();
    await expect(step(page, 2).locator("[data-slot=step-preview]")).toContainText(
      "snapshot.create",
    );
    await expect(step(page, 2)).toHaveAttribute("data-state", "pending");
    await step(page, 2).getByRole("button", { name: "Confirm and propose the plan" }).click();
    await expect(step(page, 2)).toHaveAttribute("data-state", "waiting-plan");
    const runUrl = page.url();

    // The plan is approved and applied on its own page, as any plan is.
    await step(page, 2).getByRole("link", { name: "Open the plan to approve it" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });

    // Back on the run, the step records the plan's final state.
    await page.goto(runUrl);
    await expect(step(page, 2)).toHaveAttribute("data-state", "succeeded", { timeout: 20_000 });

    // The host command previews its host, account and exact text; confirming proposes a plan.
    await step(page, 3).getByRole("button", { name: "Review this step" }).click();
    const preview = step(page, 3).locator("[data-slot=command-preview]");
    await expect(preview).toContainText("uptime");
    await expect(preview).toContainText("vm:9004");
    await step(page, 3).getByRole("button", { name: "Confirm and propose the plan" }).click();
    await expect(step(page, 3)).toHaveAttribute("data-state", "waiting-plan");
    await step(page, 3).getByRole("link", { name: "Open the plan to approve it" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });

    // The plan page shows what the command wrote, with the step: stdout, stderr and the exit code.
    await page.getByRole("button", { name: /Run the command on the host/ }).click();
    const hostOutput = page.locator("[data-slot=host-output]");
    await expect(hostOutput.locator("[data-slot=exit-code]")).toHaveText("exit code 0");
    await expect(hostOutput.locator("[data-stream=stdout]")).toContainText("load average");
    await expect(hostOutput.locator("[data-stream=stderr]")).toBeVisible();

    // The run shows the exit code and the output, and is finished.
    await page.goto(runUrl);
    await expect(step(page, 3)).toHaveAttribute("data-state", "succeeded", { timeout: 20_000 });
    await openStep(page, 3);
    await expect(step(page, 3).locator("[data-slot=exit-code]")).toContainText("0");
    await step(page, 3)
      .getByRole("button", { name: /Output/ })
      .click();
    await expect(step(page, 3).locator("[data-slot=output-stdout]")).toContainText("load average");
    await expect(page.locator("[data-slot=run-band]")).toContainText("Run finished");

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
});
