// Spec 172 SC1 to SC4 over /mcp, on the real Cedar engine: a policy that reads a tool's arguments,
// tools/list cut by policy per caller, a log-only policy, and policy ids on audit rows.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const POLICIES = `
@id("no-reboot-9003")
@reason("vm 9003 is not rebooted by an agent key")
forbid (principal is AgentKey, action == Action::"tool:plan_change", resource)
when { context has input && context.input.action == "vm.reboot" && context.input has vmid && context.input.vmid == 9003 };

@id("reversible-no-nodes")
@reason("reversible keys do not list nodes")
forbid (principal is AgentKey, action == Action::"tool:list_nodes", resource)
when { principal.tier == "reversible" };

@id("trial-get-vm-9001")
@mode("log-only")
forbid (principal is AgentKey, action == Action::"tool:get_vm", resource)
when { context has input && context.input.vmid == 9001 };
`;

let h: Harness;
let session: { cookie: string; csrf: string };

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "ip-policy-"));
  const file = join(dir, "policies.cedar");
  writeFileSync(file, POLICIES);
  h = await startHarness({
    configEnv: { IP_AUTHZ: "cedar", IP_AUTHZ_POLICY_FILE: file },
  });
  const cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  session = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
});
afterAll(() => h.close());

const makeKey = async (tier: string) => {
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${session.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": session.csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: `key-${tier}`, tier }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { secret: string }).secret;
};

const rpc = async (key: string, method: string, params?: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
  });
  return (await res.json()) as {
    error?: unknown;
    result?: { tools?: { name: string }[]; isError?: boolean };
  };
};

describe("an argument policy over /mcp (SC1)", () => {
  it("denies exactly the call it names and allows the others", async () => {
    const key = await makeKey("reversible");
    const bad = await rpc(key, "tools/call", {
      name: "plan_change",
      arguments: { action: "vm.reboot", vmid: 9003 },
    });
    expect(bad.error !== undefined || bad.result?.isError === true).toBe(true);
    const denied = (await h.audits()).find(
      (e) => e.tool === "authz.denied" && e.actor.kind === "agent",
    );
    expect(denied?.authz).toEqual({ decision: "deny", policyIds: ["no-reboot-9003"] });
    const ok = await rpc(key, "tools/call", {
      name: "plan_change",
      arguments: { action: "vm.reboot", vmid: 9001 },
    });
    expect(ok.result?.isError).not.toBe(true);
  });
});

describe("tools/list shows what the caller may call (SC2)", () => {
  it("omits a tool a policy forbids for one key and keeps it for another", async () => {
    const reversible = await makeKey("reversible");
    const destructive = await makeKey("destructive");
    const a = ((await rpc(reversible, "tools/list")).result?.tools ?? []).map((t) => t.name);
    const b = ((await rpc(destructive, "tools/list")).result?.tools ?? []).map((t) => t.name);
    expect(a).not.toContain("list_nodes");
    expect(a).toContain("list_vms");
    expect(b).toContain("list_nodes");
  });
});

describe("a log-only policy (SC3) and policy ids on rows (SC4)", () => {
  it("lets the call run, writes authz.would_deny, and names the policy on the rows", async () => {
    const key = await makeKey("destructive");
    const res = await rpc(key, "tools/call", { name: "get_vm", arguments: { vmid: 9001 } });
    expect(res.result?.isError).not.toBe(true);
    const rows = await h.audits();
    const would = rows.find((e) => e.tool === "authz.would_deny");
    expect(would?.args).toMatchObject({ policyIds: ["trial-get-vm-9001"] });
    expect(would?.authz?.policyIds).toEqual(["trial-get-vm-9001"]);
    const ran = rows.filter((e) => e.tool === "get_vm" && e.outcome === "succeeded").at(-1);
    expect(ran?.authz?.decision).toBe("allow");
    expect(ran?.authz?.policyIds.length).toBeGreaterThan(0);
  });
});
