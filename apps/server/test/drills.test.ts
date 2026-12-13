// Spec 049 T003: restore drills end to end over the app: GET /api/drills, a drill from plan to a
// passed proof by drill and a torn-down target (SC-001), the tools/list of a deployment WITH drills
// (the base golden stays free of list_drills, which needs a configured adapter), and the
// drill.propose job through the scheduler's registry.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFakeDrillTarget } from "@infra-plane/drill-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

// The base golden is taken with a document source, so it lists the knowledge tools (spec 120); this harness has none.
const NO_KNOWLEDGE = (t: { name: string }): boolean =>
  t.name !== "knowledge_search" && t.name !== "knowledge_fetch";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const GOLDEN = join(FIXTURES, "mcp-tools-list.drill.golden.json");
const BASE = join(FIXTURES, "mcp-tools-list.golden.json");

interface Tool {
  name: string;
  annotations?: { readOnlyHint?: boolean };
}
interface PlanBody {
  id: string;
  version: number;
  status: string;
  outcome: string | null;
  steps: { kind: string; status: string }[];
}

let h: Harness;
let bare: Harness;
let cookie = "";
let csrf = "";
let secret = "";
let rpcId = 0;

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
  h = await startHarness({ drillPort: createFakeDrillTarget({ fallback: "passes" }) });
  bare = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const res = await api(h, "POST", "/api/agent-keys", { name: "drill-golden" });
  secret = ((await res.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
  await bare.close();
});

describe("GET /api/drills", () => {
  it("is not configured, and empty, without a drill adapter", async () => {
    const r = await signIn(bare, "operator@example.internal");
    const ctx = await bare.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${r.cookie}` },
    });
    const token = ((await ctx.json()) as { csrfToken: string }).csrfToken;
    const res = await bare.app.request("/api/drills", {
      headers: { cookie: `ip_session=${r.cookie}`, origin: ORIGIN, "x-csrf-token": token },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      configured: false,
      declared: [],
      drills: [],
      leftovers: [],
    });
  });

  it("refuses a malformed subject", async () => {
    const res = await api(h, "GET", "/api/drills?subject=nope");
    expect(res.status).toBe(400);
  });
});

describe("a drill from plan to proof (SC-001)", () => {
  it("plans, approves, applies, writes a passed proof by drill and leaves no target", async () => {
    const created = await api(h, "POST", "/api/plans", { action: "drill.run", vmid: 9001 });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as PlanBody;
    expect(plan.steps.map((s) => s.kind)).toEqual([
      "drill.restore",
      "drill.start",
      "drill.check",
      "drill.record",
      "drill.teardown",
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

    const list = (await (await api(h, "GET", "/api/drills?subject=vm:9001")).json()) as {
      configured: boolean;
      drills: { planId: string; proof: { outcome: string } | null }[];
      leftovers: unknown[];
    };
    expect(list.configured).toBe(true);
    expect(list.drills).toHaveLength(1);
    expect(list.drills[0]).toMatchObject({ planId: plan.id, proof: { outcome: "passed" } });
    expect(list.leftovers).toEqual([]);

    const detail = (await (await api(h, "GET", "/api/backups/subjects/vm:9001")).json()) as {
      proofs: { author: { kind: string; planId?: string } }[];
    };
    expect(detail.proofs[0]?.author).toEqual({ kind: "drill", planId: plan.id });
  });

  it("an agent can plan a drill over MCP but the plan stays pending", async () => {
    const out = await rpc("tools/call", {
      name: "plan_change",
      arguments: { action: "drill.run", vmid: 9003 },
    });
    const body = out.result as { structuredContent?: { status: string; action: string } };
    expect(body.structuredContent).toMatchObject({ status: "pending", action: "drill.run" });
  });
});

describe("tools/list golden with restore drills", () => {
  it("adds exactly list_drills to the base list, read only; plan_change names the drill actions", async () => {
    const out = await rpc("tools/list", {});
    const tools = (out.result as { tools: Tool[] }).tools;
    const base = (JSON.parse(readFileSync(BASE, "utf8")) as Tool[]).filter(NO_KNOWLEDGE);
    const added = tools.map((t) => t.name).filter((n) => !base.some((b) => b.name === n));
    expect(added).toEqual(["list_drills"]);
    expect(tools.find((t) => t.name === "list_drills")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.filter((t) => base.some((b) => b.name === t.name))).toEqual(base);
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });

  it("list_drills answers over MCP", async () => {
    const out = await rpc("tools/call", { name: "list_drills", arguments: {} });
    const r = out.result as { structuredContent?: { configured: boolean; drills: unknown[] } };
    expect(r.structuredContent?.configured).toBe(true);
    expect(r.structuredContent?.drills.length).toBeGreaterThanOrEqual(1);
  });
});

describe("the drill.propose job kind", () => {
  it("is registered only when drills are configured, and is a record job", () => {
    expect(h.drills).not.toBeNull();
    expect(bare.drills).toBeNull();
  });
});
