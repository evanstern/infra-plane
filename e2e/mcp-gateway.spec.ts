// End-to-end walk of specs/077-mcp-auth-gateway, user stories 1 to 3, against the demo stack
// (IP_MCP_UPSTREAMS=fake, control port 9508):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo upstream is in-process: `demo` has three tools (echo and stats read-only, restart_thing
// not; the demo config names all three in allowTools under allowList, spec 078) and one resource.
// Nothing leaves the process. The walks undo what they change, so the suite can run again on the
// same stack.
import { expect, type Page, test } from "@playwright/test";

// The demo compose file publishes the control port on 9508 (spec 077 D11).
const CONTROL = "http://127.0.0.1:9508";
const BASE = "http://localhost:8080";

async function signIn(page: Page, returnTo = "/settings?open=mcp-servers"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

/** Creates a key on the Agent keys page and returns its secret. */
async function createKey(page: Page, name: string, upstreams: string): Promise<string> {
  await page.goto("/agent-keys");
  const keys = page.locator("#agent-keys");
  await keys.getByLabel("Name", { exact: true }).fill(name);
  if (upstreams) await keys.getByLabel("MCP servers (optional)").fill(upstreams);
  await keys.getByLabel("Tier", { exact: true }).selectOption("destructive");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByText(`Key created: ${name}`)).toBeVisible();
  const key = (await keys.locator("code").first().textContent())?.trim() ?? "";
  expect(key.length).toBeGreaterThan(16);
  return key;
}

type Rpc = {
  status: number;
  body: {
    id?: unknown;
    result?: Record<string, unknown>;
    error?: { code: number; data?: { error?: { code: string } } };
  } | null;
};

async function gw(
  key: string | null,
  upstream: string,
  method: string,
  params?: unknown,
  id = 1,
): Promise<Rpc> {
  const res = await fetch(`${BASE}/mcp/gateway/${upstream}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const errCode = (r: Rpc): string | undefined => r.body?.error?.data?.error?.code;

async function upstreamCalls(): Promise<{ method: string; tool: string | null }[]> {
  const res = await fetch(`${CONTROL}/upstream/calls`);
  return ((await res.json()) as { calls: { method: string; tool: string | null }[] }).calls;
}

const section = (page: Page) => page.getByTestId("mcp-servers");
const row = (page: Page, name: string) => section(page).getByTestId(`mcp-row-${name}`);
// A server's address, policy, tools, Disable and Reset are in its Edit dialog (spec 164).
const dialog = (page: Page) => page.getByRole("dialog");
async function openEdit(page: Page, name: string) {
  await row(page, name).getByRole("button", { name: "Edit" }).click();
  await expect(dialog(page)).toBeVisible();
  return dialog(page);
}
/** Removes (or resets) a server through its Edit dialog and the confirm. */
async function removeServer(page: Page, name: string) {
  await (await openEdit(page, name)).getByRole("button", { name: "Reset" }).click();
  await page.getByRole("button", { name: "Remove server" }).click();
}

test.describe("MCP auth gateway", () => {
  test.afterEach(async () => {
    await fetch(`${CONTROL}/upstream/down`, { method: "DELETE" });
    await fetch(`${CONTROL}/upstream/slow`, { method: "DELETE" });
  });

  test("story 1: an agent key reaches the demo upstream; a tool outside allowTools is refused", async ({
    page,
  }) => {
    await signIn(page);
    const stamp = Date.now();
    const key = await createKey(page, `e2e-gw-${stamp}`, "demo");
    const bare = await createKey(page, `e2e-gw-bare-${stamp}`, "");
    await fetch(`${CONTROL}/upstream/calls`, { method: "DELETE" });

    // The agent sees the upstream's tools the policy names.
    const init = await gw(key, "demo", "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "e2e", version: "0" },
    });
    expect(init.status).toBe(200);
    const list = await gw(key, "demo", "tools/list", undefined, 2);
    const names = ((list.body?.result?.tools ?? []) as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(["echo", "stats", "restart_thing"]);
    const echoed = await gw(
      key,
      "demo",
      "tools/call",
      { name: "echo", arguments: { text: "hi" } },
      3,
    );
    expect(JSON.stringify(echoed.body?.result)).toContain("hi");

    // A tool that is not in allowTools is refused, and the upstream never sees it.
    const refused = await gw(key, "demo", "tools/call", { name: "wipe_thing", arguments: {} }, 4);
    expect(errCode(refused)).toBe("gateway.tool_not_allowed");
    expect((await upstreamCalls()).map((c) => c.tool)).not.toContain("wipe_thing");

    // A key that does not list the upstream, and a request without a key.
    const denied = await gw(bare, "demo", "ping");
    expect([
      denied.status,
      (denied.body as { error: { code: string } } | null)?.error.code,
    ]).toEqual([403, "gateway.not_allowed"]);
    expect((await gw(null, "demo", "ping")).status).toBe(401);

    // The calls are on the Audit page under the Gateway filter, without arguments.
    await page.goto("/audit");
    await page.getByLabel("Surface").selectOption("gateway");
    await page.getByRole("button", { name: "Filter" }).click();
    const table = page.getByRole("table");
    await expect(table.getByText("gateway.tools/call").first()).toBeVisible();
    await expect(table.getByText("gateway.initialize").first()).toBeVisible();
    await expect(table.getByText(/gateway\.tool_not_allowed/).first()).toBeVisible();
    await expect(table.getByText(/\bhi\b/)).toHaveCount(0);
    await expect(table.getByText("ui", { exact: true })).toHaveCount(0);

    // Taking restart_thing out of allowTools (Settings -> MCP servers) refuses it; Reset undoes it.
    // The list takes one tool per line, and Save is asynchronous: wait for the form to close
    // before calling, and Reset in `finally` so a failure cannot leave the override behind for the
    // stories that follow.
    await page.goto("/settings?open=mcp-servers");
    const edit = await openEdit(page, "demo");
    try {
      await edit.getByLabel("Allowed tools").fill("echo\nstats");
      await page.getByRole("button", { name: "Save server" }).click();
      await expect(page.getByRole("button", { name: "Save server" })).toHaveCount(0);
      const blocked = await gw(
        key,
        "demo",
        "tools/call",
        { name: "restart_thing", arguments: { name: "x" } },
        5,
      );
      expect(errCode(blocked)).toBe("gateway.tool_not_allowed");
    } finally {
      await page.goto("/settings?open=mcp-servers");
      await expect(row(page, "demo")).toBeVisible();
      const again = await openEdit(page, "demo");
      const reset = again.getByRole("button", { name: "Reset" });
      if (await reset.isVisible()) {
        await reset.click();
        const confirm = page.getByRole("button", { name: "Reset to file values" });
        await confirm.click();
        await expect(confirm).toHaveCount(0);
        await expect(reset).toHaveCount(0);
      } else {
        await again.getByRole("button", { name: "Close" }).click();
      }
    }
    const again = await gw(
      key,
      "demo",
      "tools/call",
      { name: "restart_thing", arguments: { name: "x" } },
      6,
    );
    expect(JSON.stringify(again.body?.result)).toContain("restarted x");
  });

  test("story 2: Settings lists the demo server from config, Check shows the tools, a missing header is reported", async ({
    page,
  }) => {
    await signIn(page);
    const demo = row(page, "demo");
    await demo.getByRole("button", { name: "Check" }).click();
    await expect(demo).toContainText("of 3 tools offered");
    const demoEdit = await openEdit(page, "demo");
    await expect(demoEdit).toContainText("from config");
    await expect(demoEdit).toContainText("allowList");
    const echo = demoEdit.getByTestId("tool-echo");
    await expect(echo).toContainText("read-only");
    await expect(echo).toContainText("allowed");
    const restart = demoEdit.getByTestId("tool-restart_thing");
    await expect(restart).toContainText("not read-only");
    await expect(restart).toContainText("allowed");
    await demoEdit.getByRole("button", { name: "Close" }).click();

    // Add a server whose header variable is not set: Check says so before connecting.
    await page.getByRole("button", { name: "Add server" }).click();
    await section(page).getByLabel("Name", { exact: true }).fill("e2e-added");
    await section(page).getByLabel("URL").fill("http://demo.example.internal/mcp");
    await section(page).getByLabel("Headers").fill("Authorization = IP_MCP_E2E_NOT_SET");
    await page.getByRole("button", { name: "Save server" }).click();
    const added = row(page, "e2e-added");
    await expect(added).toContainText("Header missing: IP_MCP_E2E_NOT_SET");
    await added.getByRole("button", { name: "Check" }).click();
    const addedEdit = await openEdit(page, "e2e-added");
    await expect(addedEdit.getByTestId("header-IP_MCP_E2E_NOT_SET")).toHaveText("missing");
    await expect(addedEdit).toContainText("a header variable is not set");
    await expect(addedEdit.getByTestId("tool-echo")).toHaveCount(0);

    // Take the header off and Check lists the tools; the policy `all` shows a warning.
    await addedEdit.getByLabel("Headers").fill("");
    await addedEdit.getByLabel("Tool policy").selectOption("all");
    await page.getByRole("button", { name: "Save server" }).click();
    await added.getByRole("button", { name: "Check" }).click();
    const addedAgain = await openEdit(page, "e2e-added");
    await expect(addedAgain.getByTestId("policy-all-warning")).toBeVisible();
    await expect(addedAgain.getByTestId("tool-restart_thing")).toContainText("allowed");

    // Disable, then remove it (an app-only server is removed by Reset).
    await addedAgain.getByRole("button", { name: "Disable" }).click();
    await expect(added).toContainText("Disabled");
    await removeServer(page, "e2e-added");
    await expect(page.getByTestId("mcp-row-e2e-added")).toHaveCount(0);
  });

  test("story 3: an upstream that is down or slow answers with a code, audited as failed", async ({
    page,
  }) => {
    await signIn(page);
    // A server with a short timeout, so "slower than timeoutMs" is quick to show.
    await page.getByRole("button", { name: "Add server" }).click();
    await section(page).getByLabel("Name", { exact: true }).fill("e2e-slow");
    await section(page).getByLabel("URL").fill("http://demo.example.internal/mcp");
    await section(page).getByLabel("Timeout (ms)").fill("300");
    await page.getByRole("button", { name: "Save server" }).click();
    await expect(row(page, "e2e-slow")).toBeVisible();
    const key = await createKey(page, `e2e-gw-down-${Date.now()}`, "demo, e2e-slow");

    expect((await fetch(`${CONTROL}/upstream/down`, { method: "POST" })).status).toBe(204);
    const started = Date.now();
    const down = await gw(key, "demo", "ping");
    expect(errCode(down)).toBe("gateway.upstream_unreachable");
    expect(Date.now() - started).toBeLessThan(15_000);
    expect((await fetch(`${CONTROL}/upstream/down`, { method: "DELETE" })).status).toBe(204);
    expect((await gw(key, "demo", "ping")).status).toBe(200);

    const slow = await fetch(`${CONTROL}/upstream/slow`, {
      method: "POST",
      body: JSON.stringify({ ms: 1500 }),
    });
    expect(slow.status).toBe(204);
    const late = await gw(key, "e2e-slow", "ping");
    expect(errCode(late)).toBe("gateway.upstream_timeout");

    await page.goto("/audit");
    await page.getByLabel("Surface").selectOption("gateway");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page.getByText(/gateway\.upstream_timeout/).first()).toBeVisible();
    await expect(page.getByText(/gateway\.upstream_unreachable/).first()).toBeVisible();

    await page.goto("/settings?open=mcp-servers");
    await removeServer(page, "e2e-slow");
    await expect(page.getByTestId("mcp-row-e2e-slow")).toHaveCount(0);
  });

  test("story 4: a new upstream with the default policy lists no tools until the operator names them", async ({
    page,
  }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Add server" }).click();
    await section(page).getByLabel("Name", { exact: true }).fill("e2e-default");
    await section(page).getByLabel("URL").fill("http://demo.example.internal/mcp");
    await page.getByRole("button", { name: "Save server" }).click();
    const added = row(page, "e2e-default");
    await expect(added).toBeVisible();

    // Check shows each tool's own read-only mark as a hint, and every tool blocked (in Edit).
    await added.getByRole("button", { name: "Check" }).click();
    const edit = await openEdit(page, "e2e-default");
    await expect(edit).toContainText("allowList");
    await expect(edit.getByTestId("tool-echo")).toContainText("read-only");
    await expect(edit.getByTestId("tool-echo")).toContainText("blocked");
    await expect(edit.getByTestId("tool-stats")).toContainText("blocked");
    await edit.getByRole("button", { name: "Close" }).click();

    const key = await createKey(page, `e2e-gw-default-${Date.now()}`, "e2e-default");
    const list = await gw(key, "e2e-default", "tools/list");
    expect((list.body?.result?.tools ?? []) as unknown[]).toEqual([]);
    const call = await gw(key, "e2e-default", "tools/call", {
      name: "echo",
      arguments: { text: "hi" },
    });
    expect(errCode(call)).toBe("gateway.tool_not_allowed");

    await page.goto("/settings?open=mcp-servers");
    await removeServer(page, "e2e-default");
    await expect(page.getByTestId("mcp-row-e2e-default")).toHaveCount(0);
  });
});
