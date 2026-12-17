// End-to-end walk of specs/073-scheduled-drift/quickstart.md sections 1 to 4, against the demo stack
// (IP_DESIRED_STATE=fake, IP_DEPLOY=fake, IP_IAC=fake, IP_RUNTIME=fake, IP_CATALOG=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake declared source drifts three stacks; the demo deploy runner reports a config difference
// for a stack last deployed at its first revision; the fake IaC runner has one workspace in sync
// and one drifted. Nothing runs and no host or repository is contacted. The walk changes the demo:
// it applies the shop's reconcile plan, so it runs once per fresh stack (after the deploy walk, as
// the file names sort). Its stack-drift finding (the cache the declaration omits) stays, because the
// fake runtime does not change when the fake runner deploys; step 4 therefore reads the config
// column, and switches reconcile off before the last check (specs/073-scheduled-drift D14).
import { expect, type Page, test } from "@playwright/test";

const HOST = "docker-example-01";
const TITLE = "E2E drift check";
const stackPath = (stack: string) => `/estate/stacks/${encodeURIComponent(`${HOST}/${stack}`)}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const rowOf = (page: Page) =>
  page
    .getByRole("list", { name: "Schedules" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: TITLE }) });

/** How many drift checks the server holds (the API the Drift report reads). */
const checkCount = async (page: Page): Promise<number> => {
  const res = await page.request.get("/api/drift-checks?limit=50");
  return ((await res.json()) as { checks: unknown[] }).checks.length;
};

/** Presses Run now on the walk's schedule and waits until its check is stored. */
async function runCheck(page: Page): Promise<void> {
  await signIn(page, "/agents#schedules");
  const row = rowOf(page);
  await expect(row).toBeVisible();
  const before = await checkCount(page);
  await row.getByRole("button", { name: /^Run now/ }).click();
  await expect.poll(() => checkCount(page), { timeout: 60_000 }).toBe(before + 1);
}

/** Approves the plan on the page, applies it, and waits for it to be final. */
async function approveAndApply(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
}

const pendingStackPlans = (page: Page) =>
  page.locator('a[href^="/inbox/plan.pending"]').filter({ hasText: /stack\.deploy on .*shop/ });

interface PendingPlan {
  id: string;
  action: string;
  target: { stack?: string };
  params: Record<string, unknown>;
}

/** The pending deploy plans of the shop, read from the API the Inbox reads. */
const pendingShopPlans = async (page: Page): Promise<PendingPlan[]> => {
  const res = await page.request.get("/api/plans?status=pending");
  const body = (await res.json()) as { plans: PendingPlan[] };
  return body.plans.filter((p) => p.action === "stack.deploy" && p.target.stack === "shop");
};

/**
 * Rejects the shop deploy plans left pending by an earlier walk (the deploy walk leaves one): an
 * open plan stands in the way of a reconcile plan, which is the behaviour step 3 relies on.
 */
async function clearPendingShopPlans(page: Page): Promise<void> {
  await signIn(page, "/inbox");
  for (const plan of await pendingShopPlans(page)) {
    await page.goto(`/plans/${encodeURIComponent(plan.id)}`);
    await page.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByLabel("Plan status: rejected")).toBeVisible();
  }
  expect(await pendingShopPlans(page)).toHaveLength(0);
}

test.describe
  .serial("scheduled drift checks walk", () => {
    test("quickstart 1: a Drift check schedule runs, and the report shows Last checked, config drift and an Infrastructure section", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, "/agents#schedules");
      await page.getByRole("button", { name: "New schedule" }).click();
      const form = page.getByRole("form", { name: "New schedule" });
      await form.getByLabel("Title").fill(TITLE);
      await form.getByLabel("Job").selectOption("drift.check");
      await form.getByLabel("Every", { exact: true }).fill("1");
      await form.getByLabel("Unit").selectOption("days");
      await form.getByRole("button", { name: "Create schedule" }).click();
      await expect(rowOf(page)).toBeVisible();
      await runCheck(page);

      await signIn(page, "/estate/reports/drift");
      await expect(
        page.getByRole("heading", { name: "Drift", exact: true, level: 1 }),
      ).toBeVisible();
      const last = page.locator('[data-slot="last-checked"]');
      await expect(last).toContainText("Last checked");
      await expect(last.getByRole("link", { name: "Open the run" })).toHaveAttribute(
        "href",
        /^\/agents#schedule-/,
      );

      // The shop's check mode found a difference at its first revision: its Needs you row says so
      // in words, and the diff is on the stack's Changes tab, one click away (spec 159).
      const shop = page.locator('[data-slot="report-row"][data-subject$="/shop"]');
      await expect(shop).toContainText("The config check found changes against the last deploy");
      await shop.click();
      await expect(page).toHaveURL(/\/changes$/);
      await expect(page.getByRole("region", { name: "Config check", exact: true })).toContainText(
        "shop/web:4.2.0",
      );

      // The Infrastructure section (under All) lists both workspaces, names only.
      await page.goBack();
      await page.getByRole("tab", { name: /All/ }).click();
      const infra = page.getByRole("region", { name: "Infrastructure", exact: true });
      const workspaces = infra.getByRole("table", { name: "Workspaces", exact: true });
      await expect(workspaces.getByRole("row", { name: /compute/ })).toContainText(
        "example_vm.web: update (memory, tags)",
      );
      await expect(
        workspaces.getByRole("row", { name: /network/ }).locator('[data-state="in-sync"]'),
      ).toBeVisible();
    });

    test("quickstart 2: the Inbox names config evidence and holds one iac.drifted item", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await signIn(page, "/inbox");
      await page
        .locator('a[href^="/inbox/drift.detected"]')
        .filter({ hasText: "Stack shop" })
        .click();
      const detail = page.getByRole("article", {
        name: /Stack shop differs from what is declared/,
      });
      await expect(detail).toBeVisible();
      await expect(detail.getByRole("group", { name: "Config check", exact: true })).toContainText(
        "shop/web:4.2.0",
      );

      const iac = page.locator('a[href^="/inbox/iac.drifted"]');
      await expect(iac).toHaveCount(1);
      await expect(iac).toContainText("compute");
      await iac.click();
      const body = page.getByRole("article", { name: /Infrastructure workspace compute differs/ });
      await expect(body.getByRole("list", { name: "Resources of compute" })).toContainText(
        "example_vm.web: update (memory, tags)",
      );
      await expect(
        body.getByRole("link", { name: "Open the Infrastructure section" }),
      ).toBeVisible();
    });

    test("quickstart 3: switching Reconcile on for the shop leaves exactly one pending deploy plan after two checks", async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await clearPendingShopPlans(page);
      await signIn(page, stackPath("shop"));
      // Reconcile is one line that opens to its switch (spec 161).
      await page.locator('[data-slot="reconcile"] summary').click();
      const sw = page.getByRole("switch", { name: "Reconcile" });
      await expect(sw).not.toBeChecked();
      await expect(page.locator('[data-slot="reconcile-source"]')).toHaveAttribute(
        "data-source",
        "off",
      );
      await sw.click();
      await expect(page.locator('[data-slot="reconcile-source"]')).toHaveAttribute(
        "data-source",
        "setting",
      );
      await expect(sw).toBeChecked();

      await runCheck(page);
      await runCheck(page);

      const open = await pendingShopPlans(page);
      expect(open).toHaveLength(1);
      expect(open[0]?.params.requester).toBe("drift.check");
      await signIn(page, "/inbox");
      await expect(pendingStackPlans(page)).toHaveCount(1);
      await pendingStackPlans(page).click();
      await page
        .getByRole("article", { name: /stack\.deploy on shop/ })
        .getByRole("link", { name: "Review and approve" })
        .click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await expect(
        page.getByRole("heading", { name: "Deploy shop on docker-example-01", level: 1 }),
      ).toBeVisible();
      await expect(page.locator('[data-slot="requester"]')).toHaveText("via drift.check");
      await expect(page.getByLabel("Plan status: pending")).toBeVisible();
    });

    test("quickstart 4: the operator approves and applies it; the next check shows the config in sync", async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await signIn(page, "/inbox");
      await pendingStackPlans(page).click();
      await page
        .getByRole("article", { name: /stack\.deploy on shop/ })
        .getByRole("link", { name: "Review and approve" })
        .click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await approveAndApply(page);

      // Switch reconcile off, so the check below does not propose a plan for the stack drift the
      // fake runtime keeps (D14), then check again.
      await page.goto(stackPath("shop"));
      await page.locator('[data-slot="reconcile"] summary').click();
      const sw = page.getByRole("switch", { name: "Reconcile" });
      await expect(sw).toBeChecked();
      await sw.click();
      await expect(sw).not.toBeChecked();
      await expect(page.locator('[data-slot="reconcile-source"]')).toContainText(
        "switched it off here",
      );
      await runCheck(page);

      await page.goto(`${stackPath("shop")}/changes`);
      const config = page.getByRole("region", { name: "Config check", exact: true });
      await expect(config.locator('[data-state="in-sync"]')).toBeVisible();
      await expect(config).toContainText("found no differences");

      await signIn(page, "/estate/reports/drift");
      // The config check no longer finds differences: the shop's row stops saying so.
      const row = page.locator('[data-slot="report-row"][data-subject$="/shop"]');
      await expect(row).not.toContainText("The config check found changes");

      // Leave the demo as the walk found it: no schedule, no pending plan.
      expect(await pendingShopPlans(page)).toHaveLength(0);
      await signIn(page, "/agents#schedules");
      await rowOf(page)
        .getByRole("button", { name: /^More actions/ })
        .click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Delete schedule" }).click();
      await expect(rowOf(page)).toHaveCount(0);
    });
  });
