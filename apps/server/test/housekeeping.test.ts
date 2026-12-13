// Spec 110: host housekeeping end to end over the app with the fake host: the node route, the
// health checks, the plan from request to applied (the update list changes), the MCP operation and
// the configuration keys. No hypervisor or host is ever contacted.
import { createHousekeepingService } from "@infra-plane/core";
import { createFakeHousekeeping } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildHousekeeping } from "../src/housekeeping-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const problemsOf = (env: Env): string => {
  try {
    loadConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) return e.message;
    throw e;
  }
  return "";
};

describe("housekeeping configuration (R6)", () => {
  it("is off when unset, and takes fake with the documented defaults", () => {
    expect(loadConfig(base).housekeeping).toBeNull();
    expect(loadConfig({ ...base, IP_HOUSEKEEPING: "fake" }).housekeeping).toEqual({
      source: "fake",
      wearoutPct: 80,
      securityGraceDays: 7,
    });
  });

  it("takes the thresholds and refuses out-of-range values", () => {
    const c = loadConfig({
      ...base,
      IP_HOUSEKEEPING: "fake",
      IP_HOUSEKEEPING_WEAROUT_PCT: "90",
      IP_HOUSEKEEPING_SECURITY_GRACE_DAYS: "0",
    });
    expect(c.housekeeping).toMatchObject({ wearoutPct: 90, securityGraceDays: 0 });
    expect(problemsOf({ ...base, IP_HOUSEKEEPING_WEAROUT_PCT: "101" })).toContain(
      "IP_HOUSEKEEPING_WEAROUT_PCT",
    );
    expect(problemsOf({ ...base, IP_HOUSEKEEPING_SECURITY_GRACE_DAYS: "-1" })).toContain(
      "IP_HOUSEKEEPING_SECURITY_GRACE_DAYS",
    );
    expect(problemsOf({ ...base, IP_HOUSEKEEPING: "ssh" })).toContain("IP_HOUSEKEEPING");
  });

  it("refuses proxmox without a Proxmox hypervisor, naming the doc", () => {
    const msg = problemsOf({ ...base, IP_HOUSEKEEPING: "proxmox" });
    expect(msg).toContain("IP_HOUSEKEEPING");
    expect(msg).toContain("docs/host-housekeeping.md");
  });

  it("accepts proxmox with a Proxmox hypervisor and refuses fake in production", () => {
    const pve: Env = {
      ...base,
      IP_HYPERVISOR: "proxmox",
      IP_PVE_URL: "https://pve.example.internal:8006",
      IP_PVE_TOKEN_ID: "infra-plane@pve!ci",
      IP_PVE_TOKEN_SECRET: "00000000-0000-4000-8000-000000000000",
      IP_HOUSEKEEPING: "proxmox",
    };
    expect(loadConfig(pve).housekeeping?.source).toBe("proxmox");
    expect(problemsOf({ ...base, IP_HOUSEKEEPING: "fake", NODE_ENV: "production" })).toContain(
      "IP_HOUSEKEEPING",
    );
  });

  it("builds nothing when unset and a service for fake", () => {
    const clock = () => new Date();
    expect(buildHousekeeping(loadConfig(base), { clock })).toBeNull();
    const built = buildHousekeeping(loadConfig({ ...base, IP_HOUSEKEEPING: "fake" }), { clock });
    expect(built?.port.kind).toBe("fake");
  });
});

interface PlanBody {
  id: string;
  version: number;
  status: string;
  outcome: string | null;
  steps: { kind: string; status: string }[];
  target: { kind: string; node: string };
}

let h: Harness;
let bare: Harness;
const sessions = new Map<Harness, { cookie: string; csrf: string }>();
let secret = "";
let rpcId = 0;
const clock = () => new Date();

const api = (hh: Harness, method: string, path: string, body?: unknown) =>
  hh.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${sessions.get(hh)?.cookie ?? ""}`,
      origin: ORIGIN,
      "x-csrf-token": sessions.get(hh)?.csrf ?? "",
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const rpc = async (method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

beforeAll(async () => {
  const port = createFakeHousekeeping({ clock, instance: "demo" });
  const housekeeping = createHousekeepingService({ clock, instances: [port] });
  await housekeeping.refreshNow();
  h = await startHarness({ housekeeping });
  bare = await startHarness();
  for (const hh of [h, bare]) {
    const r = await signIn(hh, "operator@example.internal");
    const cookie = r.cookie ?? "";
    const ctx = await hh.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${cookie}` },
    });
    sessions.set(hh, { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken });
  }
  const key = await api(h, "POST", "/api/agent-keys", { name: "housekeeping-agent" });
  secret = ((await key.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
  await bare.close();
});

describe("GET /api/nodes/:node/housekeeping", () => {
  it("serves updates, disks, firewall and the checks, audited", async () => {
    const res = await api(h, "GET", "/api/nodes/node-a/housekeeping");
    expect(res.status).toBe(200);
    const v = (await res.json()) as {
      node: string;
      updates: { pending: number; security: number };
      disks: { device: string; wearoutPct: number; state: string }[];
      firewall: { cluster: boolean; node: boolean };
      checks: { id: string; state: string }[];
      canRefresh: boolean;
    };
    expect(v.node).toBe("node-a");
    expect(v.updates).toMatchObject({ pending: 3, security: 1 });
    expect(v.disks.find((d) => d.wearoutPct === 85)?.state).toBe("degraded");
    expect(v.firewall).toEqual({ cluster: true, node: false });
    expect(v.canRefresh).toBe(true);
    expect(v.checks.map((c) => c.id).sort()).toEqual([
      "housekeeping:demo/node-a/disk/sda",
      "housekeeping:demo/node-a/disk/sdb",
      "housekeeping:demo/node-a/firewall",
      "housekeeping:demo/node-a/updates",
    ]);
    const audit = (await h.audits()).filter((a) => a.tool === "housekeeping.node");
    expect(audit.at(-1)?.outcome).toBe("succeeded");
  });

  it("answers 404 for an unknown node and for a deployment without housekeeping", async () => {
    expect((await api(h, "GET", "/api/nodes/node-z/housekeeping")).status).toBe(404);
    expect((await api(bare, "GET", "/api/nodes/node-a/housekeeping")).status).toBe(404);
  });
});

describe("the MCP operation", () => {
  it("offers get_host_housekeeping and plan_change names the refresh plan", async () => {
    const list = (await rpc("tools/list", {})) as {
      result?: { tools: { name: string; description: string }[] };
    };
    const names = (list.result?.tools ?? []).map((t) => t.name);
    expect(names).toContain("get_host_housekeeping");
    const plan = list.result?.tools.find((t) => t.name === "plan_change");
    expect(plan?.description).toContain("node.updates.refresh");
    const call = (await rpc("tools/call", {
      name: "get_host_housekeeping",
      arguments: { node: "node-a" },
    })) as { result?: { structuredContent?: { nodes: { node: string }[] } } };
    expect(call.result?.structuredContent?.nodes.map((n) => n.node)).toEqual(["node-a"]);
  });
});

describe("a refresh from plan to applied (SC3)", () => {
  it("plans, is approved by the operator, applies, and the update list changes", async () => {
    const before = (await (await api(h, "GET", "/api/nodes/node-a/housekeeping")).json()) as {
      updates: { pending: number };
    };
    const created = await api(h, "POST", "/api/plans", {
      action: "node.updates.refresh",
      params: { node: "node-a" },
    });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as PlanBody;
    expect(plan.target).toMatchObject({ kind: "node", node: "node-a" });
    expect(plan.steps.map((s) => s.kind)).toEqual(["node.updates.refresh"]);
    const approved = await api(h, "POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    expect(approved.status).toBe(200);
    const applied = await api(h, "POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, {
      waitSec: 20,
    });
    const done = (await applied.json()) as PlanBody;
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    const after = (await (await api(h, "GET", "/api/nodes/node-a/housekeeping")).json()) as {
      updates: { pending: number };
    };
    expect(after.updates.pending).toBe(before.updates.pending + 1);
  });

  it("is refused without housekeeping configured", async () => {
    const res = await api(bare, "POST", "/api/plans", {
      action: "node.updates.refresh",
      params: { node: "node-a" },
    });
    expect(res.status).toBe(422);
  });
});
