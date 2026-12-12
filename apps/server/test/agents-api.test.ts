// Spec 052 over HTTP: agent runtimes and runs. The fake runtime is the agent: it reads state,
// proposes a plan through the real gate as its own key, and waits. Every call is audited once; the
// key's secret reaches the operator once and the audit log never.
import {
  agentRuntimeCheckSchema,
  agentRuntimeListSchema,
  createdAgentRuntimeSchema,
  runListSchema,
  runSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ agentRuntime: "fake" });
  await h.agent.agentRuntimes.ensure("system", { name: "demo-agent", kind: "fake" });
});
afterAll(async () => {
  await h.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (op: Operator, method: string, path: string, json?: unknown, csrf = true) => {
  const headers = new Headers({ cookie: `ip_session=${op.cookie}`, origin: ORIGIN });
  if (csrf) headers.set("x-csrf-token", op.csrf);
  if (json !== undefined) headers.set("content-type", "application/json");
  return h.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};
const enc = encodeURIComponent;
const auditedBy = async (run: () => Promise<unknown>, tool: string) => {
  const before = (await h.audits()).length;
  await run();
  return (await h.audits()).slice(before).filter((e) => e.tool === tool);
};

describe("runtimes", () => {
  it("requires an operator session and the CSRF token", async () => {
    expect((await h.app.request("/api/agents/runtimes")).status).toBe(401);
    const op = await signInOperator();
    expect(
      (await call(op, "POST", "/api/agents/runtimes", { name: "x", kind: "fake" }, false)).status,
    ).toBe(403);
  });

  it("lists the configured runtime and the kinds on offer", async () => {
    const op = await signInOperator();
    const res = await call(op, "GET", "/api/agents/runtimes");
    expect(res.status).toBe(200);
    const body = agentRuntimeListSchema.parse(await res.json());
    expect(body.kinds).toEqual(["hermes", "fake"]);
    expect(body.runtimes.map((r) => r.name)).toEqual(["demo-agent"]);
    // Each runtime shows what its adapter can do (spec 079 D4).
    expect(body.runtimes[0]?.capabilities).toEqual({ stream: false, cancel: true, resume: true });
  });

  it("checks a runtime with a cheap read, audited once", async () => {
    const op = await signInOperator();
    const [rt] = agentRuntimeListSchema.parse(
      await (await call(op, "GET", "/api/agents/runtimes")).json(),
    ).runtimes;
    const entries = await auditedBy(async () => {
      const res = await call(op, "POST", `/api/agents/runtimes/${enc(rt?.id ?? "")}/check`);
      expect(res.status).toBe(200);
      expect(agentRuntimeCheckSchema.parse(await res.json())).toMatchObject({
        ok: true,
        status: "Reachable",
      });
    }, "agent.runtime.check");
    expect(entries).toHaveLength(1);
    expect((await call(op, "POST", `/api/agents/runtimes/${enc("missing")}/check`)).status).toBe(
      404,
    );
    expect(
      (await call(op, "POST", `/api/agents/runtimes/${enc(rt?.id ?? "")}/check`, undefined, false))
        .status,
    ).toBe(403);
  });

  it("adds a runtime, showing the agent key once and never auditing it", async () => {
    const op = await signInOperator();
    let secret = "";
    const entries = await auditedBy(async () => {
      const res = await call(op, "POST", "/api/agents/runtimes", { name: "second", kind: "fake" });
      expect(res.status).toBe(201);
      const body = createdAgentRuntimeSchema.parse(await res.json());
      secret = body.secret;
      expect(body.secret).toMatch(/^ipk_/);
      expect(body.mcpUrl).toBe("http://localhost:8080/mcp");
      expect(body.runtime.keyPrefix.length).toBe(8);
    }, "agent.runtime.add");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.outcome).toBe("succeeded");
    expect(JSON.stringify(await h.audits())).not.toContain(secret);
    // Listed afterwards without the secret.
    const list = await (await call(op, "GET", "/api/agents/runtimes")).text();
    expect(list).not.toContain(secret);
  });

  it("refuses bad input and a duplicate name", async () => {
    const op = await signInOperator();
    expect(
      (await call(op, "POST", "/api/agents/runtimes", { name: "", kind: "fake" })).status,
    ).toBe(400);
    const dup = await call(op, "POST", "/api/agents/runtimes", {
      name: "demo-agent",
      kind: "fake",
    });
    expect(dup.status).toBe(422);
    const refused = (await h.audits()).filter(
      (e) => e.tool === "agent.runtime.add" && e.outcome === "refused",
    );
    expect(refused.length).toBeGreaterThanOrEqual(2);
  });

  it("revokes the runtime and its key", async () => {
    const op = await signInOperator();
    const created = createdAgentRuntimeSchema.parse(
      await (
        await call(op, "POST", "/api/agents/runtimes", { name: "to-revoke", kind: "fake" })
      ).json(),
    );
    const res = await call(op, "POST", `/api/agents/runtimes/${enc(created.runtime.id)}/revoke`);
    expect(res.status).toBe(200);
    expect(
      ((await res.json()) as { runtime: { revokedAt: string | null } }).runtime.revokedAt,
    ).not.toBeNull();
    expect((await call(op, "POST", `/api/agents/runtimes/${enc("missing")}/revoke`)).status).toBe(
      404,
    );
    // The agent key no longer verifies, so its tool calls stop.
    const mcp = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${created.secret}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcp.status).toBe(401);
  });
});

describe("runs: start, follow, plan pause, resume", () => {
  beforeAll(async () => {
    // One active runtime, so a start names none.
    for (const r of await h.agent.agentRuntimes.list()) {
      if (r.name !== "demo-agent") await h.agent.agentRuntimes.revoke(r.id);
    }
  });
  const start = async (op: Operator, body: object) => {
    const res = await call(op, "POST", "/api/agents/runs", body);
    return { res, run: res.status === 201 ? runSchema.parse(await res.json()) : null };
  };
  const get = async (op: Operator, id: string) =>
    runSchema.parse(await (await call(op, "GET", `/api/agents/runs/${enc(id)}`)).json());
  const poll = async (n: number) => {
    for (let i = 0; i < n; i++) await h.agent.agentRuns.poll();
  };

  it("walks submitted to completed through a plan the operator approves", async () => {
    const op = await signInOperator();
    const entries = await auditedBy(async () => {
      const { res, run } = await start(op, {
        task: "Check vm-example-01",
        contextIds: ["vm:9002"],
      });
      expect(res.status).toBe(201);
      expect(run?.state).toBe("submitted");
    }, "agent.run.start");
    expect(entries).toHaveLength(1);
    const listed = runListSchema.parse(await (await call(op, "GET", "/api/agents/runs")).json());
    const id = listed.runs[0]?.id as string;
    expect(listed.runs[0]).not.toHaveProperty("events");

    await poll(6);
    let run = await get(op, id);
    expect(run.state).toBe("input-required");
    expect(run.toolCalls).toBeGreaterThanOrEqual(2);
    const planId = run.waitingOnPlanId as string;
    expect(planId).toBeTruthy();
    expect(run.events.some((e) => e.type === "tool.completed" && e.name === "plan_change")).toBe(
      true,
    );

    // The plan is real, proposed by the runtime's own agent key, and the run is in the inbox.
    const plan = (await (await call(op, "GET", `/api/plans/${enc(planId)}`)).json()) as {
      status: string;
      version: number;
    };
    expect(plan.status).toBe("pending");
    const inbox = (await (await call(op, "GET", "/api/inbox")).json()) as {
      groups: { group: string; items: { kind: string }[] }[];
    };
    expect(inbox.groups.find((g) => g.group === "this-week")?.items.map((i) => i.kind)).toContain(
      "run.waiting",
    );

    // Still pending: nothing resumes.
    await poll(2);
    expect((await get(op, id)).state).toBe("input-required");

    const approved = await call(op, "POST", `/api/plans/${enc(planId)}/approve`, {
      planVersion: plan.version,
    });
    expect(approved.status).toBe(200);
    await poll(6);
    run = await get(op, id);
    expect(run).toMatchObject({ state: "completed", waitingOnPlanId: null });
    expect(run.finishedAt).not.toBeNull();
    const inboxAfter = await (await call(op, "GET", "/api/inbox")).text();
    expect(inboxAfter).not.toContain("run.waiting:");
  });

  it("returns the same run for a retried start", async () => {
    const op = await signInOperator();
    const a = await start(op, { task: "Check", idempotencyKey: "retry-1" });
    const b = await start(op, { task: "Check", idempotencyKey: "retry-1" });
    expect(b.run?.id).toBe(a.run?.id);
  });

  it("cancels a working run and refuses to cancel it twice", async () => {
    const op = await signInOperator();
    const { run } = await start(op, { task: "Check something" });
    const id = run?.id as string;
    const first = await call(op, "POST", `/api/agents/runs/${enc(id)}/cancel`);
    expect(first.status).toBe(200);
    expect(runSchema.parse(await first.json()).state).toBe("canceled");
    const second = await call(op, "POST", `/api/agents/runs/${enc(id)}/cancel`);
    expect(second.status).toBe(409);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
      "agent.run_finished",
    );
  });

  it("answers an unknown run with not-found and bad input with 400", async () => {
    const op = await signInOperator();
    expect((await call(op, "GET", `/api/agents/runs/${enc("missing")}`)).status).toBe(404);
    expect((await call(op, "POST", "/api/agents/runs", { task: "" })).status).toBe(400);
    expect((await call(op, "GET", "/api/agents/runs?state=nonsense")).status).toBe(400);
  });

  it("refuses to start with no active runtime", async () => {
    const op = await signInOperator();
    const rts = await h.agent.agentRuntimes.list();
    for (const r of rts) await h.agent.agentRuntimes.revoke(r.id);
    const res = await call(op, "POST", "/api/agents/runs", { task: "Check" });
    expect(res.status).toBe(422);
  });
});
