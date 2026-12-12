// Spec 053 SC2 and SC3 over the real MCP endpoint: an investigator key cannot apply a plan or write
// any record except a hypothesis on its own open run, and every tool that returns outside text
// returns it in the untrusted envelope.
import { runSchema, untrustedEnvelopeSchema } from "@infra-plane/contracts";
import { createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { qaFixture } from "./qa-support.js";

let h: Harness;
let cookie = "";
let csrf = "";
let rpcId = 0;

const operator = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json === undefined ? {} : { "content-type": "application/json" }),
    },
    body: json === undefined ? null : JSON.stringify(json),
  });

const rpc = async (auth: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${auth}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown>; error?: unknown };
};

const call = async (secret: string, name: string, args: unknown) => {
  const out = await rpc(secret, "tools/call", { name, arguments: args });
  const r = out.result as
    | { isError?: boolean; structuredContent?: Record<string, unknown> }
    | undefined;
  return {
    isError: r?.isError === true || out.error !== undefined,
    data: r?.structuredContent ?? {},
    raw: out,
  };
};

const toolNames = async (secret: string) =>
  (((await rpc(secret, "tools/list", {})).result?.tools ?? []) as { name: string }[]).map(
    (t) => t.name,
  );

const addRuntime = async (name: string, role: "general" | "investigator") => {
  const res = await operator("POST", "/api/agents/runtimes", { name, kind: "fake", role });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { secret: string; runtime: { id: string; role: string } };
  expect(body.runtime.role).toBe(role);
  return { secret: body.secret, id: body.runtime.id };
};

let inv1: { secret: string; id: string };
let inv2: { secret: string; id: string };
let gen: { secret: string; id: string };
let runId = "";

beforeAll(async () => {
  const demo = createDemoRuntimes();
  const runtime = createRuntimeInventoryService(
    demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
    { clock: () => new Date() },
  );
  await runtime.refreshNow();
  h = await startHarness({ runtime, qa: qaFixture().qa, agentRuntime: "fake" });
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  inv1 = await addRuntime("inv-one", "investigator");
  inv2 = await addRuntime("inv-two", "investigator");
  gen = await addRuntime("general-one", "general");
  const started = await operator("POST", "/api/agents/investigations", {
    subject: "vm:101",
    runtimeId: inv1.id,
  });
  expect(started.status).toBe(201);
  const run = runSchema.parse(await started.json());
  expect(run).toMatchObject({ kind: "investigation", subject: "vm:101", runtimeName: "inv-one" });
  runId = run.id;
});
afterAll(async () => {
  await h.close();
});

describe("the investigator key's tools", () => {
  it("offers reads, plan_change and the three new tools, never apply_change or a write", async () => {
    const names = await toolNames(inv1.secret);
    for (const t of [
      "plan_change",
      "get_plan",
      "find_runbook",
      "get_document",
      "report_hypothesis",
    ]) {
      expect(names).toContain(t);
    }
    for (const t of [
      "apply_change",
      "inbox_snooze",
      "inbox_dismiss",
      "inbox_undo",
      "update_service",
      "start_investigation",
      "show",
    ]) {
      expect(names).not.toContain(t);
    }
  });

  it("a general runtime's key sees none of the investigation tools", async () => {
    const names = await toolNames(gen.secret);
    expect(names).toContain("apply_change");
    for (const t of ["find_runbook", "get_document", "report_hypothesis"]) {
      expect(names).not.toContain(t);
    }
  });
});

describe("SC2: only a hypothesis on its own open run", () => {
  it("apply_change and every other write is an unknown tool, audited as nothing", async () => {
    const before = (await h.audits()).length;
    for (const name of [
      "apply_change",
      "inbox_snooze",
      "inbox_dismiss",
      "update_service",
      "start_investigation",
    ]) {
      const out = await call(inv1.secret, name, { planId: "x", itemId: "x", subject: "vm:1" });
      expect(out.isError, name).toBe(true);
    }
    const written = (await h.audits()).slice(before).map((e) => e.tool);
    expect(written).toEqual([]);
  });

  it("report_hypothesis on its own open run writes, audited by its key", async () => {
    const out = await call(inv1.secret, "report_hypothesis", {
      runId,
      statement: "The VM is stopped.",
      state: "open",
      evidence: ["e1"],
    });
    expect(out.isError).toBe(false);
    expect(out.data).toMatchObject({ runId, hypothesis: { id: "h1", state: "open" } });
    const entry = (await h.audits()).filter((a) => a.tool === "report_hypothesis").at(-1);
    expect(entry).toMatchObject({ outcome: "succeeded", surface: "mcp", actor: { kind: "agent" } });
    const view = runSchema.parse(
      await (await operator("GET", `/api/agents/runs/${encodeURIComponent(runId)}`)).json(),
    );
    expect(view.hypotheses).toMatchObject([
      { id: "h1", statement: "The VM is stopped.", state: "open" },
    ]);
    const updated = await call(inv1.secret, "report_hypothesis", {
      runId,
      id: "h1",
      statement: "The VM is stopped.",
      state: "supported",
      evidence: ["e1", "e2"],
    });
    expect(updated.data).toMatchObject({ hypothesis: { id: "h1", state: "supported" } });
  });

  it("another runtime's run is refused, and nothing is written", async () => {
    const out = await call(inv2.secret, "report_hypothesis", {
      runId,
      statement: "Not mine.",
      state: "open",
      evidence: [],
    });
    expect(out.isError).toBe(true);
    expect(JSON.stringify(out.data)).toContain("forbidden");
    expect((await h.audits()).filter((a) => a.tool === "report_hypothesis").at(-1)?.outcome).toBe(
      "refused",
    );
    const view = runSchema.parse(
      await (await operator("GET", `/api/agents/runs/${encodeURIComponent(runId)}`)).json(),
    );
    expect(view.hypotheses).toHaveLength(1);
  });

  it("a run that has finished is refused", async () => {
    const started = await operator("POST", "/api/agents/investigations", {
      subject: "vm:102",
      runtimeId: inv1.id,
    });
    const other = runSchema.parse(await started.json());
    await operator("POST", `/api/agents/runs/${encodeURIComponent(other.id)}/cancel`);
    const out = await call(inv1.secret, "report_hypothesis", {
      runId: other.id,
      statement: "Late.",
      state: "open",
      evidence: [],
    });
    expect(out.isError).toBe(true);
    expect(JSON.stringify(out.data)).toContain("agent.run_finished");
  });
});

describe("SC3: untrusted envelope", () => {
  it("find_runbook and get_document wrap their text, and the run shows the runbook loaded", async () => {
    const found = await call(inv1.secret, "find_runbook", { query: "restores" });
    expect(found.isError).toBe(false);
    expect(untrustedEnvelopeSchema.safeParse(found.data).success).toBe(true);
    const runbooks = (found.data.content as { runbooks: { id: string }[] }).runbooks;
    expect(runbooks.map((r) => r.id)).toEqual(["docs:runbook"]);
    const doc = await call(inv1.secret, "get_document", { id: "docs:runbook" });
    expect(doc.isError).toBe(false);
    expect(untrustedEnvelopeSchema.safeParse(doc.data).success).toBe(true);
    expect(doc.data.content).toMatchObject({
      source: "docs",
      text: expect.stringContaining("ten minutes"),
    });
    const view = runSchema.parse(
      await (await operator("GET", `/api/agents/runs/${encodeURIComponent(runId)}`)).json(),
    );
    expect(view.runbooks).toMatchObject([
      { id: "docs:runbook", title: "Restore runbook", source: "docs" },
    ]);
  });

  it("get_workload_logs wraps the lines", async () => {
    const out = await call(inv1.secret, "get_workload_logs", {
      host: "docker-example-01",
      workloadId: "demo-shop-web",
      tail: 5,
    });
    expect(out.isError).toBe(false);
    expect(untrustedEnvelopeSchema.safeParse(out.data).success).toBe(true);
    expect((out.data.content as { lines: unknown[] }).lines.length).toBeGreaterThan(0);
  });
});

describe("the investigations API", () => {
  it("returns the open investigation of a subject, and refuses without an investigator runtime", async () => {
    // The open investigation of the subject is returned before any runtime is chosen.
    const again = await operator("POST", "/api/agents/investigations", { subject: "vm:101" });
    expect(again.status).toBe(201);
    expect(runSchema.parse(await again.json()).id).toBe(runId);
    // A new subject with two investigator runtimes must name one.
    const ambiguous = await operator("POST", "/api/agents/investigations", { subject: "vm:77" });
    expect(ambiguous.status).toBe(400);
    const general = await operator("POST", "/api/agents/investigations", {
      subject: "vm:5",
      runtimeId: gen.id,
    });
    expect(general.status).toBe(422);
    const bad = await operator("POST", "/api/agents/investigations", { subject: " " });
    expect(bad.status).toBe(400);
    const audited = (await h.audits()).filter((e) => e.tool === "agent.investigation.start");
    expect(audited.length).toBeGreaterThan(0);
  });
});
