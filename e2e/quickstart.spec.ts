// End-to-end walk of specs/001-vm-lifecycle/quickstart.md section 3, against the demo stack.
// Start the stack first: docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";

const run = promisify(execFile);
const CONTROL = process.env.IP_FAKE_CONTROL_URL ?? "http://127.0.0.1:9500";
const DB_URL =
  process.env.DATABASE_URL ?? "postgres://postgres:demo-only-password@localhost:5432/infra_plane";

const VMS = [
  { name: "demo-web", vmid: 9001, running: true },
  { name: "demo-db", vmid: 9002, running: true },
  { name: "demo-ci", vmid: 9003, running: true },
  { name: "demo-off", vmid: 9004, running: false },
];

/** Change a VM's state out of band, through the fake hypervisor's control port. */
async function control(action: "start" | "stop", name: string): Promise<void> {
  const res = await fetch(`${CONTROL}/vms/${name}/${action}`, { method: "POST" });
  // 204 on success; a VM already in the requested state is fine for a reset.
  expect([204, 409]).toContain(res.status);
}

async function resetVms(): Promise<void> {
  for (const vm of VMS) await control(vm.running ? "start" : "stop", vm.name);
}

async function signIn(page: Page): Promise<void> {
  // `/` lands on the Inbox now (spec 034); this walk starts on the Estate page.
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

function row(page: Page, name: string) {
  return page.getByRole("row", { name: new RegExp(name) });
}

async function planFromInventory(page: Page, button: string): Promise<string> {
  await page.getByRole("button", { name: button }).click();
  await page.waitForURL(/\/plans\/[^/]+$/);
  return page.url().split("/plans/")[1] ?? "";
}

async function approve(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
}

async function applyInBrowser(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("outcome: succeeded")).toBeVisible();
}

/** Call one MCP tool through scripts/demo-mcp.mjs. Resolves with the tool's printed output. */
async function mcp(key: string, tool: string, args: object): Promise<{ ok: boolean; out: string }> {
  try {
    const { stdout } = await run("node", ["scripts/demo-mcp.mjs", tool, JSON.stringify(args)], {
      env: { ...process.env, IP_AGENT_KEY: key, IP_URL: "http://localhost:8080" },
    });
    return { ok: true, out: stdout };
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string };
    return { ok: false, out: `${e.stderr ?? ""}${e.stdout ?? ""}` };
  }
}

test.describe("quickstart walk", () => {
  test.beforeEach(async () => {
    await resetVms();
  });

  test("sign in shows two nodes and four VMs", async ({ page }) => {
    await signIn(page);
    // Node names are card titles, not headings.
    const main = page.getByRole("main");
    await expect(main.getByText("node-a", { exact: true })).toBeVisible();
    await expect(main.getByText("node-b", { exact: true })).toBeVisible();
    for (const vm of VMS) {
      await expect(row(page, vm.name)).toContainText(String(vm.vmid));
    }
    await expect(row(page, "demo-off")).toContainText("stopped");
    await expect(row(page, "demo-web")).toContainText("running");
    await expect(page.getByRole("button", { name: "Start demo-off" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Details for demo-web" })).toBeVisible();
  });

  test("an outside change appears live without a reload", async ({ page }) => {
    await signIn(page);
    await expect(row(page, "demo-db")).toContainText("running");
    await control("stop", "demo-db");
    await expect(row(page, "demo-db")).toContainText("stopped", { timeout: 15_000 });
  });

  test("reboot: plan, approve, apply from the browser", async ({ page }) => {
    await signIn(page);
    await planFromInventory(page, "Reboot demo-web");
    await expect(page.getByRole("heading", { name: "Restart demo-web", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Plan status: pending")).toBeVisible();
    await expect(page.getByText("Asks the guest of demo-web to restart.")).toBeVisible();
    await page.getByRole("tab", { name: "What it touches" }).click();
    await expect(page.getByText("Expected result:").first()).toBeVisible();
    await approve(page);
    await applyInBrowser(page);
    const taskLog = page.getByRole("log", { name: "Task log" });
    await expect(taskLog).toBeVisible();
    await expect(taskLog.locator('[data-slot="log-time"]').first()).toHaveText(/\d/);
    await expect(page.getByRole("button", { name: "Run now" })).toHaveCount(0);
  });

  test("snapshot, then destructive rollback with a safety snapshot", async ({ page }) => {
    const snap = `e2e-${Date.now()}`;
    await signIn(page);
    await page.goto("/estate/vms/9002/snapshots");
    await expect(page.getByRole("heading", { name: "Snapshots", exact: true })).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill(snap);
    await page.getByLabel("Description").fill("created by the e2e walk");
    await expect(page.getByLabel("Include memory")).toBeVisible();
    await page.getByRole("button", { name: "Take snapshot" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await approve(page);
    await applyInBrowser(page);

    await page.goto("/estate/vms/9002/snapshots");
    const safety = page.getByRole("cell", { name: /^ip-safety-[0-9a-f]{8}$/ });
    await expect(page.getByRole("cell", { name: snap, exact: true })).toBeVisible();
    const safetyBefore = await safety.count();
    await page.getByRole("button", { name: `Roll back to ${snap}` }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Destructive action" })).toBeVisible();
    await expect(page.getByText("Raw action:")).toBeVisible();
    await expect(page.getByRole("term").filter({ hasText: "name" }).first()).toBeVisible();
    // The raw change is open in view on a destructive plan; the steps are one line each, in words.
    await expect(
      page.getByRole("list", { name: "Steps" }).getByText("Roll the VM back to the snapshot"),
    ).toBeVisible();
    const approveButton = page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ });
    await expect(approveButton).toBeDisabled();
    await page
      .getByRole("checkbox", {
        name: `I understand demo-db (VMID 9002) loses all changes since snapshot ${snap}`,
      })
      .check();
    await expect(approveButton).toBeEnabled();
    await approve(page);
    await applyInBrowser(page);

    await page.goto("/estate/vms/9002/snapshots");
    await expect(safety).toHaveCount(safetyBefore + 1);
  });

  test("drift: a change after planning invalidates the plan", async ({ page }) => {
    await signIn(page);
    await planFromInventory(page, "Shut down demo-ci");
    await approve(page);
    await control("stop", "demo-ci");
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(
      page.getByText(
        "The VM changed after this plan was made, so the plan is invalidated. Plan the change again.",
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Plan status: invalid")).toBeVisible();
  });

  test("agent surface: plan by key, approve in the browser, apply by key", async ({ page }) => {
    await signIn(page);
    await page.goto("/agent-keys");
    const keys = page.locator("#agent-keys");
    const keyName = `e2e-agent-${Date.now()}`;
    await keys.getByLabel("Name", { exact: true }).fill(keyName);
    await keys.getByLabel("Tier", { exact: true }).selectOption("destructive");
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.getByText(`Key created: ${keyName}`)).toBeVisible();
    const key = (await keys.locator("code").first().textContent())?.trim() ?? "";
    expect(key.length).toBeGreaterThan(16);

    // The tool list has no approve tool.
    const listed = await fetch("http://localhost:8080/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(listed.status).toBe(200);
    const tools = (await listed.json()).result.tools.map((t: { name: string }) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["plan_change", "apply_change", "get_plan"]));
    expect(tools.filter((n: string) => /approv/i.test(n))).toEqual([]);

    const planned = await mcp(key, "plan_change", { action: "vm.reboot", vmid: 9001 });
    expect(planned.ok, planned.out).toBe(true);
    const planId = JSON.parse(planned.out).id as string;
    expect(planId).toBeTruthy();

    const early = await mcp(key, "apply_change", { planId });
    expect(early.ok).toBe(false);
    expect(early.out).toMatch(/not approved/i);

    await page.goto(`/plans/${planId}`);
    await expect(page.getByLabel("Plan status: pending")).toBeVisible();
    await approve(page);

    const applied = await mcp(key, "apply_change", { planId, waitSec: 30 });
    expect(applied.ok, applied.out).toBe(true);
    await page.reload();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    const again = await mcp(key, "apply_change", { planId });
    expect(again.ok).toBe(false);

    await page.goto("/agent-keys");
    // Revoke is in the key's Edit, not on its row; the row then says Revoked.
    await page.getByRole("button", { name: `Edit ${keyName}` }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: `Revoke ${keyName}` })
      .click();
    await expect(
      page.locator("#agent-keys [data-slot=settings-row]").filter({ hasText: keyName }),
    ).toContainText("Revoked");
  });
});

// Tamper runs last and undoes its change, so the suite can run again on the same stack.
test.describe
  .serial("audit integrity", () => {
    test("the chain is intact, breaks after tampering, and is restored", async ({ page }) => {
      await signIn(page);
      await page.goto("/audit");
      const status = page.getByRole("status");
      await page.getByRole("button", { name: "Verify integrity" }).click();
      await expect(status).toHaveText("Chain intact");

      const pg = createRequire(`${process.cwd()}/packages/store-postgres/package.json`)("pg");
      const client = new pg.Client({ connectionString: DB_URL });
      await client.connect();
      try {
        const rows = await client.query(
          "SELECT id, body FROM records WHERE type = 'audit' AND seq IS NOT NULL ORDER BY seq",
        );
        const target = rows.rows[Math.floor(rows.rowCount / 2)];

        await run("node", ["scripts/demo-tamper.mjs"]);
        await page.getByRole("button", { name: "Verify integrity" }).click();
        await expect(status).toContainText(/Broken at entry #\d+: /);

        // Restore the original body so the next run starts from an intact chain.
        await client.query("BEGIN");
        await client.query("ALTER TABLE records DISABLE TRIGGER ALL");
        await client.query("UPDATE records SET body = $2 WHERE id = $1", [target.id, target.body]);
        await client.query("ALTER TABLE records ENABLE TRIGGER ALL");
        await client.query("COMMIT");
      } finally {
        await client.end();
      }
      await page.getByRole("button", { name: "Verify integrity" }).click();
      await expect(status).toHaveText("Chain intact");
    });
  });
