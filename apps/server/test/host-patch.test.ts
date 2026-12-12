// Spec 063 T001: patching a VM through a gated plan, end to end over the app with the demo hosts
// (SC-001): a VM goes from "security updates" to "up to date" through one patch plan, with a safety
// snapshot taken first; the operator alone approves; a VM with no patch config is refused; and
// plan_change names host.patch in the MCP description.
import { createDemoHostActions, createDemoHostFacts } from "@infra-plane/host-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

interface PlanBody {
  id: string;
  version: number;
  status: string;
  outcome: string | null;
  steps: { kind: string; status: string; message: string | null }[];
}

let h: Harness;
let bare: Harness;
let cookie = "";
let csrf = "";
let rpcId = 0;
let secret = "";

const api = (hh: Harness, method: string, path: string, body?: unknown) =>
  hh.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

beforeAll(async () => {
  const facts = createDemoHostFacts();
  const actions = createDemoHostActions({ facts });
  h = await startHarness({ hygienePort: facts, hostActionsPort: actions });
  bare = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const key = await api(h, "POST", "/api/agent-keys", { name: "patch-agent" });
  secret = ((await key.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
  await bare.close();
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

describe("a patch from plan to up to date (SC-001)", () => {
  it("plans with a safety snapshot first, applies, and the hygiene view shows no security updates", async () => {
    const before = (await (await api(h, "GET", "/api/hygiene/vm:9001")).json()) as {
      facts: { updates: { security: number } } | null;
    };
    // The demo has not been collected yet: run the job's work through a re-collect after apply.
    expect(before.facts === null || before.facts.updates.security === 3).toBe(true);

    const created = await api(h, "POST", "/api/plans", {
      action: "host.patch",
      vmid: 9001,
      params: { scope: "security" },
    });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as PlanBody;
    expect(plan.steps.map((s) => s.kind)).toEqual([
      "snapshot.create",
      "host.patch",
      "hygiene.recollect",
    ]);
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

    const after = (await (await api(h, "GET", "/api/hygiene/vm:9001")).json()) as {
      state: string;
      facts: { updates: { security: number; pending: number } };
    };
    expect(after.facts.updates.security).toBe(0);
    expect(after.state).toBe("updates");
    const snaps = (await (await api(h, "GET", "/api/vms/9001/snapshots")).json()) as unknown;
    expect(JSON.stringify(snaps)).toContain("ip-safety-");
  });

  it("a second plan for the same scope is refused: nothing is pending", async () => {
    const res = await api(h, "POST", "/api/plans", {
      action: "host.patch",
      vmid: 9001,
      params: { scope: "security" },
    });
    expect(res.status).toBe(422);
  });

  it("the reboot fixture leaves reboot required in the facts and in the plan's patch step", async () => {
    const created = await api(h, "POST", "/api/plans", {
      action: "host.patch",
      vmid: 9002,
      params: { scope: "all" },
    });
    const plan = (await created.json()) as PlanBody;
    await api(h, "POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    const done = (await (
      await api(h, "POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, { waitSec: 20 })
    ).json()) as PlanBody;
    expect(done.outcome).toBe("succeeded");
    expect(JSON.parse(done.steps[1]?.message ?? "{}")).toMatchObject({ rebootRequired: true });
  });
});

describe("without a host-actions port", () => {
  it("a patch plan is refused as unsupported", async () => {
    const r = await signIn(bare, "operator@example.internal");
    const ctx = await bare.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${r.cookie}` },
    });
    const token = ((await ctx.json()) as { csrfToken: string }).csrfToken;
    const res = await bare.app.request("/api/plans", {
      method: "POST",
      headers: {
        cookie: `ip_session=${r.cookie}`,
        origin: ORIGIN,
        "x-csrf-token": token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "host.patch", vmid: 9001, params: { scope: "all" } }),
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unsupported");
  });
});

describe("plan_change over MCP", () => {
  it("names host.patch and its scope in its description", async () => {
    const list = await rpc("tools/list", {});
    const tools = (list.result?.tools ?? []) as { name: string; description: string }[];
    const planChange = tools.find((t) => t.name === "plan_change");
    expect(planChange?.description).toContain("host.patch");
    expect(planChange?.description).toMatch(/security/);
  });

  it("an agent can propose a patch, and cannot approve it", async () => {
    const proposed = await rpc("tools/call", {
      name: "plan_change",
      arguments: { action: "host.patch", vmid: 9001, params: { scope: "all" } },
    });
    const text = JSON.stringify(proposed.result);
    expect(text).toContain("host.patch");
    const tools = ((await rpc("tools/list", {})).result?.tools ?? []) as { name: string }[];
    expect(tools.map((t) => t.name)).not.toContain("approve_plan");
  });
});
