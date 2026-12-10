// US3 (snapshot list) and US5 (review) over both surfaces (T074, T083): snapshots after a gated
// snapshot.create, audit filters by actor, VM and outcome, pagination, integrity check, and the
// refusal of a bad filter value audited like every other call.
import { type AuditEntry, actorKeyOf, PortError } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let op: Operator;
let secret: string;
let keyId: string;
beforeAll(async () => {
  h = await startHarness();
  op = await signInOperator(h);
  const res = await api(op, "POST", "/api/agent-keys", { name: "review-test" });
  const created = (await res.json()) as { key: { id: string }; secret: string };
  secret = created.secret;
  keyId = created.key.id;
});
afterAll(async () => {
  await h.close();
});

interface Operator {
  readonly h: Harness;
  readonly cookie: string;
  readonly csrf: string;
}
interface SnapshotsBody {
  vm: { vmid: number; node: string; name: string };
  snapshots: {
    name: string;
    takenAt: string;
    description: string;
    includesMemory: boolean;
    parent: string | null;
  }[];
  error?: { code: string; message: string };
}
interface AuditJson {
  id: string;
  seq: number;
  at: string;
  createdAt: string;
  actorKey?: string;
  vmid?: number | null;
  tool: string;
  outcome: string;
  planId: string | null;
  reason: string | null;
}
interface AuditBody {
  entries: AuditJson[];
  nextCursor: string | null;
  error?: { code: string; message: string };
}

const signInOperator = async (on: Harness): Promise<Operator> => {
  const r = await signIn(on, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await on.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return {
    h: on,
    cookie: r.cookie,
    csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken,
  };
};

const api = (o: Operator, method: string, path: string, body?: unknown) =>
  o.h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${o.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": o.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const getJson = async <T>(path: string): Promise<{ status: number; body: T }> => {
  const res = await api(op, "GET", path);
  return { status: res.status, body: (await res.json()) as T };
};

let rpcId = 0;
const mcp = async <T = Record<string, unknown>>(name: string, args: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const out = (await res.json()) as {
    result?: {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content: { text?: string }[];
    };
  };
  return {
    isError: out.result?.isError === true,
    data: (out.result?.structuredContent ?? {}) as unknown as T,
    text: out.result?.content?.[0]?.text ?? "",
  };
};

const lastAudit = async (tool: string): Promise<AuditEntry | undefined> =>
  (await h.audits()).filter((a) => a.tool === tool).at(-1);

/** Creates a snapshot through the write gate: plan → approve → apply, all over the UI API. */
const snapshotThroughGate = async (vmid: number, name: string): Promise<void> => {
  const planned = await api(op, "POST", "/api/plans", {
    action: "snapshot.create",
    vmid,
    params: { name, description: `made by review.test ${name}` },
  });
  expect(planned.status).toBe(201);
  const p = (await planned.json()) as { id: string; version: number };
  const id = encodeURIComponent(p.id);
  expect(
    (await api(op, "POST", `/api/plans/${id}/approve`, { planVersion: p.version })).status,
  ).toBe(200);
  const applied = await api(op, "POST", `/api/plans/${id}/apply`, {});
  expect(((await applied.json()) as { status: string }).status).toBe("applied");
};

describe("snapshots", () => {
  it("lists a VM's snapshots newest first after a gated snapshot.create (API)", async () => {
    await snapshotThroughGate(9001, "review-a");
    await snapshotThroughGate(9001, "review-b");

    const { status, body } = await getJson<SnapshotsBody>("/api/vms/9001/snapshots");
    expect(status).toBe(200);
    expect(body.vm).toEqual({ vmid: 9001, node: "node-a", name: "demo-web" });
    expect(body.snapshots.map((s) => s.name)).toEqual(["review-b", "review-a"]);
    const [b, a] = body.snapshots;
    expect(b).toMatchObject({
      description: "made by review.test review-b",
      includesMemory: false,
      parent: "review-a",
    });
    expect(a?.parent).toBeNull();
    expect(new Date(b?.takenAt ?? "").toISOString()).toBe(b?.takenAt);

    const entry = await lastAudit("list_snapshots");
    expect(entry).toMatchObject({ surface: "ui", outcome: "succeeded", vmid: 9001 });
  });

  it("refuses an unknown VM with 404 and audits the refusal", async () => {
    const { status, body } = await getJson<SnapshotsBody>("/api/vms/4242/snapshots");
    expect(status).toBe(404);
    expect(body.error?.code).toBe("not-found");
    expect(await lastAudit("list_snapshots")).toMatchObject({
      outcome: "refused",
      vmid: 4242,
    });
  });

  it("serves the same body through the list_snapshots tool", async () => {
    const api9001 = await getJson<SnapshotsBody>("/api/vms/9001/snapshots");
    const tool = await mcp<SnapshotsBody>("list_snapshots", { vmid: 9001 });
    expect(tool.isError).toBe(false);
    expect(tool.data).toEqual(api9001.body);
    expect(await lastAudit("list_snapshots")).toMatchObject({
      surface: "mcp",
      outcome: "succeeded",
      actorKey: `agent:${keyId}`,
    });

    const unknown = await mcp("list_snapshots", { vmid: 4242 });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain("not-found");
    expect(await lastAudit("list_snapshots")).toMatchObject({ surface: "mcp", outcome: "refused" });
  });

  it("answers 503 when the hypervisor cannot list snapshots", async () => {
    const fake = createFakeHypervisor();
    const down = await startHarness({
      hypervisor: {
        ...fake,
        listSnapshots: async () => {
          throw new PortError("Unreachable", "connection refused");
        },
      },
    });
    try {
      const o = await signInOperator(down);
      const res = await api(o, "GET", "/api/vms/9001/snapshots");
      expect(res.status).toBe(503);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unreachable");
      const entry = (await down.audits()).filter((a) => a.tool === "list_snapshots").at(-1);
      expect(entry?.outcome).toBe("refused");
    } finally {
      await down.close();
    }
  });
});

describe("audit review", () => {
  it("filters by actor, VM and outcome in the store, newest first", async () => {
    const operatorKey = (await h.audits()).find((a) => a.actor.kind === "operator")?.actorKey;
    expect(operatorKey).toMatch(/^operator:/);

    const byOperator = await getJson<AuditBody>(
      `/api/audit?actor=${encodeURIComponent(operatorKey ?? "")}`,
    );
    expect(byOperator.status).toBe(200);
    expect(byOperator.body.entries.length).toBeGreaterThan(0);
    expect(byOperator.body.entries.every((e) => e.actorKey === operatorKey)).toBe(true);

    const agentKey = actorKeyOf({ kind: "agent", keyId });
    const byAgent = await getJson<AuditBody>(`/api/audit?actor=${encodeURIComponent(agentKey)}`);
    expect(byAgent.body.entries.length).toBeGreaterThan(0);
    expect(byAgent.body.entries.every((e) => e.actorKey === agentKey)).toBe(true);
    expect(byAgent.body.entries.map((e) => e.tool)).toContain("list_snapshots");

    const byVm = await getJson<AuditBody>("/api/audit?vmid=9001");
    expect(byVm.body.entries.length).toBeGreaterThan(0);
    expect(byVm.body.entries.every((e) => e.vmid === 9001)).toBe(true);
    expect(byVm.body.entries.map((e) => e.tool)).toEqual(
      expect.arrayContaining(["plan_change", "list_snapshots"]),
    );

    const refused = await getJson<AuditBody>("/api/audit?outcome=refused");
    expect(refused.body.entries.length).toBeGreaterThan(0);
    expect(refused.body.entries.every((e) => e.outcome === "refused")).toBe(true);
    expect(refused.body.entries.some((e) => e.tool === "list_snapshots" && e.vmid === 4242)).toBe(
      true,
    );

    const combined = await getJson<AuditBody>(
      `/api/audit?vmid=9001&outcome=succeeded&actor=${encodeURIComponent(agentKey)}`,
    );
    expect(combined.body.entries.length).toBeGreaterThan(0);
    for (const e of combined.body.entries) {
      expect(e).toMatchObject({ vmid: 9001, outcome: "succeeded", actorKey: agentKey });
    }

    // Newest first, with ISO timestamps.
    const times = byOperator.body.entries.map((e) => Date.parse(e.createdAt));
    expect(times).toEqual([...times].sort((x, y) => y - x));
    const first = byOperator.body.entries[0];
    expect(new Date(first?.at ?? "").toISOString()).toBe(first?.at);
  });

  it("filters by plan and by time range", async () => {
    const approved = (await h.audits()).find((a) => a.tool === "approve" && a.planId !== null);
    const planId = approved?.planId ?? "";
    expect(planId).not.toBe("");
    const byPlan = await getJson<AuditBody>(`/api/audit?planId=${encodeURIComponent(planId)}`);
    expect(byPlan.body.entries.length).toBeGreaterThan(0);
    expect(byPlan.body.entries.every((e) => e.planId === planId)).toBe(true);

    const future = new Date(Date.now() + 3_600_000).toISOString();
    const none = await getJson<AuditBody>(`/api/audit?from=${encodeURIComponent(future)}`);
    expect(none.body).toEqual({ entries: [], nextCursor: null });
  });

  it("pages newest first with no duplicates or gaps", async () => {
    // Every read is audited, so reads alone push the log past one page.
    for (let i = 0; i < 60; i++) await getJson<SnapshotsBody>("/api/vms/9002/snapshots");
    const before = await h.audits();
    expect(before.length).toBeGreaterThan(50);
    const seen: AuditJson[] = [];
    let cursor: string | null = null;
    do {
      const q: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const page = await getJson<AuditBody>(`/api/audit${q}`);
      expect(page.status).toBe(200);
      expect(page.body.entries.length).toBeLessThanOrEqual(50);
      seen.push(...page.body.entries);
      cursor = page.body.nextCursor;
    } while (cursor !== null);
    const ids = seen.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of before) expect(ids).toContain(e.id);
    const times = seen.map((e) => Date.parse(e.createdAt));
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });

  it("audits every audit read", async () => {
    await getJson<AuditBody>("/api/audit?vmid=9002");
    expect(await lastAudit("query_audit")).toMatchObject({
      surface: "ui",
      outcome: "succeeded",
      args: { vmid: "9002" },
    });
  });

  it("refuses a bad outcome value with 400 and audits the refusal", async () => {
    const bad = await getJson<AuditBody>("/api/audit?outcome=exploded");
    expect(bad.status).toBe(400);
    expect(bad.body.error?.code).toBe("bad-input");
    expect(bad.body.error?.message).toContain("outcome");
    expect(await lastAudit("query_audit")).toMatchObject({
      surface: "ui",
      outcome: "refused",
      reason: expect.stringContaining("outcome"),
    });

    expect((await getJson<AuditBody>("/api/audit?vmid=abc")).status).toBe(400);
    expect((await getJson<AuditBody>("/api/audit?from=yesterday")).status).toBe(400);
    expect((await getJson<AuditBody>("/api/audit?cursor=garbage")).status).toBe(400);

    const tool = await mcp("query_audit", { outcome: "exploded" });
    expect(tool.isError).toBe(true);
    expect(tool.text).toContain("bad-input");
    expect(await lastAudit("query_audit")).toMatchObject({ surface: "mcp", outcome: "refused" });
  });

  it("serves the same filters through the query_audit tool", async () => {
    const tool = await mcp<AuditBody>("query_audit", { vmid: 9001, outcome: "succeeded" });
    expect(tool.isError).toBe(false);
    expect(tool.data.entries.length).toBeGreaterThan(0);
    for (const e of tool.data.entries)
      expect(e).toMatchObject({ vmid: 9001, outcome: "succeeded" });
  });

  it("verifies the chain intact through the API and the tool", async () => {
    const res = await api(op, "POST", "/api/audit/verify");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ intact: true });
    expect(await lastAudit("verify_audit")).toMatchObject({ surface: "ui", outcome: "succeeded" });

    const tool = await mcp("verify_audit", {});
    expect(tool.isError).toBe(false);
    expect(tool.data).toEqual({ intact: true });
    expect(await lastAudit("verify_audit")).toMatchObject({ surface: "mcp", outcome: "succeeded" });
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });
});
