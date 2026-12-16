// End-to-end walk of specs/044-workload-runtime/quickstart.md sections 2, 4 and 5, against the demo
// stack (IP_RUNTIME=fake, two fake container hosts placed on VMs 9001 and 9002):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { expect, type Page, test } from "@playwright/test";

const RUNTIME_CONTROL = process.env.IP_RUNTIME_CONTROL_URL ?? "http://127.0.0.1:9502";
const HOST = "docker-example-01";
const stackPath = (stack: string) => `/estate/stacks/${encodeURIComponent(`${HOST}/${stack}`)}`;

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

async function emit(workloadId: string, text: string): Promise<void> {
  const res = await fetch(
    `${RUNTIME_CONTROL}/runtime/${HOST}/workloads/${encodeURIComponent(workloadId)}/emit`,
    { method: "POST", body: JSON.stringify({ text }) },
  );
  expect(res.status).toBe(204);
}

test.describe("workload runtime walk", () => {
  test("quickstart 2: a VM lists its stacks; a stack shows containers, volumes and networks", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate/vms/9001");
    // Spec 160: "What runs here" lists each stack as one line that links to its page.
    await expect(page.getByRole("heading", { name: "What runs here" })).toBeVisible();
    const rows = page.locator('[data-slot="stack-row"]');
    const stacks = rows.filter({ hasText: "shop" }).first();
    await expect(stacks).toBeVisible();
    await expect(stacks).toContainText(/\d+ of \d+ containers? running/);
    await expect(rows.filter({ hasText: "proxy" }).first()).toBeVisible();

    await stacks.click();
    await expect(page).toHaveURL(
      (url) => decodeURIComponent(url.pathname) === decodeURIComponent(stackPath("shop")),
    );
    // Each container is one line (spec 161); volumes and networks are one line that opens.
    const containers = page.getByRole("list", { name: "Containers" });
    await expect(containers.getByRole("listitem").filter({ hasText: "shop-web-1" })).toBeVisible();
    await expect(
      containers.getByRole("listitem").filter({ hasText: "shop-worker-1" }),
    ).toBeVisible();
    await expect(
      containers.getByRole("listitem").filter({ hasText: "shop-cache-1" }),
    ).toBeVisible();
    await page.locator('[data-slot="storage-line"] summary').click();
    await expect(page.getByRole("table", { name: "Volumes" }).getByText("shop_db")).toBeVisible();
    await expect(
      page.getByRole("table", { name: "Networks" }).getByText("shop_default"),
    ).toBeVisible();
  });

  test("quickstart 4: Logs tab shows lines, search narrows, Follow appends, Stop ends it", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, stackPath("shop"));
    await page.getByRole("link", { name: "Logs" }).click();
    // With a log store (spec 061) the tab opens on the store; the runtime stream is one switch away.
    await page.getByRole("checkbox", { name: "Live from the runtime" }).check();
    const log = page.getByRole("log");
    await expect(log.getByText("listening on :8080")).toBeVisible();
    await expect(log.getByText("GET /cart 200")).toBeVisible();

    // Search narrows the lines to the match.
    await page.getByRole("searchbox", { name: "Search logs" }).fill("slow query");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(log.getByText("WARN slow query (812 ms)")).toBeVisible();
    await expect(log.getByText("GET /cart 200")).toHaveCount(0);
    await expect(page.getByText(/Searched the last .* lines/)).toBeVisible();
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(log.getByText("GET /cart 200")).toBeVisible();

    // Follow appends a new line; Stop ends it.
    await page.getByRole("button", { name: "Follow", exact: true }).click();
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    await expect(stop).toBeVisible();
    const line = `e2e follow line ${Date.now()}`;
    await expect(async () => {
      await emit("demo-shop-web", line);
      await expect(log.getByText(line)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000, intervals: [500, 1_000, 2_000] });
    await stop.click();
    await expect(page.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
  });

  test("quickstart 5: restart a workload through a plan: approve, apply, succeeds", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // The proxy stack has one workload, so its actions sit in the head's Actions menu (spec 142).
    await signIn(page, stackPath("proxy"));
    await page.getByRole("button", { name: "Actions for proxy" }).click();
    await page.getByRole("menuitem", { name: /^Restart proxy-edge-1/ }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByLabel("Plan status: pending")).toBeVisible();

    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    // The audit log records the restart: the plan_change row carries the workload's plan target
    // (workloadName). apply_change rows carry no target, and no row names the action.
    await page.goto("/audit");
    const planRow = page
      .getByRole("row")
      .filter({ hasText: "plan_change" })
      .filter({ hasText: "proxy-edge-1" })
      .first();
    await expect(planRow).toBeVisible();
  });
});
