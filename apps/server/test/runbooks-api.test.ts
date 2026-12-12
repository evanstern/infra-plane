// Spec 118 over HTTP: the runbook routes against the demo document source. The walk is the
// demo runbook on the stopped VM 9004 (a snapshot, which leaves the VM as it was).
import {
  runbookListSchema,
  runbookRunSchema,
  runbookRunsSchema,
  runbookStepResultSchema,
  runbookViewSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ configEnv: { IP_FAKE_SOURCE: "true" } });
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

const call = (op: Operator, method: string, path: string, json?: unknown) => {
  const headers = new Headers({ cookie: `ip_session=${op.cookie}`, origin: ORIGIN });
  if (method !== "GET") headers.set("x-csrf-token", op.csrf);
  if (json !== undefined) headers.set("content-type", "application/json");
  return h.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};

const enc = encodeURIComponent;
const RUNBOOK = "docs:runbook-snapshot-vm";

describe("runbook routes", () => {
  it("require a session and refuse agent keys", async () => {
    expect((await h.app.request("/api/runbooks")).status).toBe(401);
    const res = await h.app.request("/api/runbooks/runs", {
      method: "POST",
      headers: { authorization: "Bearer ip_agent_nope", "content-type": "application/json" },
      body: JSON.stringify({ runbookId: RUNBOOK }),
    });
    expect(res.status).toBe(401);
  });

  it("lists the demo runbook with three runnable steps and one invalid", async () => {
    const op = await signInOperator();
    const res = await call(op, "GET", "/api/runbooks");
    expect(res.status).toBe(200);
    const list = runbookListSchema.parse(await res.json());
    const rb = list.runbooks.find((r) => r.id === RUNBOOK);
    expect(rb).toMatchObject({ runnableSteps: 3, invalidSteps: 1, lastRun: null });
  });

  it("reads the parsed runbook", async () => {
    const op = await signInOperator();
    const res = await call(op, "GET", `/api/runbooks/get?id=${enc(RUNBOOK)}`);
    const v = runbookViewSchema.parse(await res.json());
    expect(v.params.map((p) => p.name)).toEqual(["entity", "snapshot"]);
    const cells = v.segments.flatMap((s) => (s.kind === "cell" ? [s.cell] : []));
    expect(cells.map((c) => c.valid)).toEqual([true, true, true, false]);
    expect((await call(op, "GET", `/api/runbooks/get?id=${enc("docs:nope")}`)).status).toBe(404);
  });

  it("walks the runbook from start to a finished run, through a plan", async () => {
    const op = await signInOperator();
    const before = (await h.audits()).length;
    const start = await call(op, "POST", "/api/runbooks/runs", {
      runbookId: RUNBOOK,
      params: { entity: "vm:9004", snapshot: `api-${Date.now()}` },
    });
    expect(start.status).toBe(201);
    const run = runbookRunSchema.parse(await start.json());
    expect(run.steps.map((s) => s.state)).toEqual(["pending", "pending", "pending", "skipped"]);
    const base = `/api/runbooks/runs/${enc(run.id)}`;

    // Consecutive reads run on and stop before the write.
    const reads = runbookStepResultSchema.parse(
      await (await call(op, "POST", `${base}/step`, { toNextWrite: true })).json(),
    );
    expect(reads.run.steps.map((s) => s.state).slice(0, 3)).toEqual([
      "succeeded",
      "succeeded",
      "pending",
    ]);
    expect(reads.run.steps[0]?.raw).toContain("9004");

    // The write previews, and nothing is made until it is confirmed.
    const preview = runbookStepResultSchema.parse(
      await (await call(op, "POST", `${base}/step`, {})).json(),
    );
    expect(preview.preview?.operation).toBe("plan_change");
    expect(preview.run.steps[2]?.state).toBe("pending");
    const made = runbookStepResultSchema.parse(
      await (await call(op, "POST", `${base}/step`, { confirm: true })).json(),
    );
    const step = made.run.steps[2];
    expect(step).toMatchObject({ state: "waiting-plan", planState: "pending" });
    const planId = step?.planId as string;

    const plan = (await (await call(op, "GET", `/api/plans/${enc(planId)}`)).json()) as {
      version: number;
    };
    expect(
      (await call(op, "POST", `/api/plans/${enc(planId)}/approve`, { planVersion: plan.version }))
        .status,
    ).toBe(200);
    const approved = runbookRunSchema.parse(await (await call(op, "GET", base)).json());
    expect(approved.steps[2]?.planState).toBe("approved");
    const applied = await call(op, "POST", `/api/plans/${enc(planId)}/apply`, { waitSec: 30 });
    expect(applied.status).toBe(200);
    const done = runbookRunSchema.parse(await (await call(op, "GET", base)).json());
    expect(done.steps[2]).toMatchObject({ state: "succeeded", planState: "applied" });
    expect(done.state).toBe("finished");

    const tools = (await h.audits()).slice(before).map((e) => e.tool);
    expect(tools).toContain("runbook.run.started");
    expect(tools).toContain("runbook.run.finished");
    expect(tools.filter((t) => t === "runbook.run.start")).toHaveLength(1);
  });

  it("lists runs and shows the finished run on the Timeline", async () => {
    const op = await signInOperator();
    const runs = runbookRunsSchema.parse(
      await (await call(op, "GET", `/api/runbooks/runs?runbookId=${enc(RUNBOOK)}`)).json(),
    );
    expect(runs.runs.length).toBeGreaterThan(0);
    const tl = (await (
      await call(op, "GET", "/api/timeline?kind=runbook.run&limit=20")
    ).json()) as {
      events: { kind: string; link: string | null }[];
    };
    expect(tl.events[0]?.kind).toBe("runbook.run");
    expect(tl.events[0]?.link).toContain("/agents/runbooks/");
  });

  it("refuses bad input and a step out of order", async () => {
    const op = await signInOperator();
    expect((await call(op, "POST", "/api/runbooks/runs", { runbookId: RUNBOOK })).status).toBe(400);
    const start = await call(op, "POST", "/api/runbooks/runs", {
      runbookId: RUNBOOK,
      params: { entity: "vm:9004" },
    });
    const run = runbookRunSchema.parse(await start.json());
    const out = await call(op, "POST", `/api/runbooks/runs/${enc(run.id)}/step`, { step: 2 });
    expect(out.status).toBe(422);
    const skip = await call(op, "POST", `/api/runbooks/runs/${enc(run.id)}/skip`, {
      step: 0,
      reason: "not needed",
    });
    expect(runbookRunSchema.parse(await skip.json()).steps[0]).toMatchObject({
      state: "skipped",
      skipReason: "not needed",
    });
  });
});
