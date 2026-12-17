// Spec 068 T006 over HTTP: the eval routes, the audit entry per call, operator-only, and the
// demo set offered with the fake sources.
import {
  type EvalRunView,
  evalRunListSchema,
  evalRunViewSchema,
  evalSetListSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let plain: Harness;
beforeAll(async () => {
  h = await startHarness({
    configEnv: { IP_LLM_KIND: "fake", IP_FAKE_SOURCE: "true", IP_APP_DOCS: "on" },
  });
  plain = await startHarness();
});
afterAll(async () => {
  await h.close();
  await plain.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const signInOperator = async (hh: Harness): Promise<Operator> => {
  const r = await signIn(hh, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await hh.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (hh: Harness, op: Operator, method: string, path: string, json?: unknown) => {
  const headers = new Headers({
    cookie: `ip_session=${op.cookie}`,
    origin: ORIGIN,
    "x-csrf-token": op.csrf,
  });
  if (json !== undefined) headers.set("content-type", "application/json");
  return hh.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};
const code = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

describe("eval routes", () => {
  it("refuse a missing session and an agent key", async () => {
    expect((await h.app.request("/api/evals/sets")).status).toBe(401);
    const agent = await h.app.request("/api/evals/runs", {
      method: "POST",
      headers: { authorization: "Bearer not-a-real-key", "content-type": "application/json" },
      body: JSON.stringify({ set: "demo" }),
    });
    expect(agent.status).toBe(401);
  });

  it("offer no set without fake sources or IP_EVAL_SETS", async () => {
    const op = await signInOperator(plain);
    const sets = evalSetListSchema.parse(
      await (await call(plain, op, "GET", "/api/evals/sets")).json(),
    );
    expect(sets.sets).toEqual([]);
    const res = await call(plain, op, "POST", "/api/evals/runs", { set: "demo" });
    expect(res.status).toBe(404);
  });

  it("run the demo set: start at once, finish, list, read, audit once per call", async () => {
    const op = await signInOperator(h);
    const before = (await h.audits()).length;
    const sets = evalSetListSchema.parse(
      await (await call(h, op, "GET", "/api/evals/sets")).json(),
    );
    expect(sets.sets.map((s) => s.name)).toEqual(["demo"]);
    expect(sets.sets[0]?.caseCount).toBeGreaterThan(0);

    const started = await call(h, op, "POST", "/api/evals/runs", { set: "demo" });
    expect(started.status).toBe(202);
    const run = evalRunViewSchema.parse(await started.json());
    expect(run.state).toBe("running");

    let view: EvalRunView = run;
    for (let i = 0; i < 300 && view.state === "running"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      view = evalRunViewSchema.parse(
        await (await call(h, op, "GET", `/api/evals/runs/${encodeURIComponent(run.runId)}`)).json(),
      );
    }
    expect(view.state).toBe("finished");
    // Answer cases and task cases (spec 170) are scored apart; together they are the set's cases.
    expect(view.cases.length + view.taskCases.length).toBe(sets.sets[0]?.caseCount ?? -1);
    expect(view.taskCases.length).toBeGreaterThanOrEqual(3);
    expect(view.taskCases.every((c) => c.passed && c.passHatK === 1)).toBe(true);
    expect(view.taskTotals).toMatchObject({ passHatKShare: 1, flips: 0, minefieldHits: 0 });
    expect(view.totals?.passed).toBe(view.totals?.cases);
    expect(view.cases.every((c) => c.conversationId !== null)).toBe(true);

    const list = evalRunListSchema.parse(
      await (await call(h, op, "GET", "/api/evals/runs?set=demo")).json(),
    );
    expect(list.runs.map((r) => r.runId)).toContain(run.runId);
    expect(
      await code(
        await call(h, op, "POST", `/api/evals/runs/${encodeURIComponent(run.runId)}/cancel`),
      ),
    ).toBe("precheck-failed");

    const tools = (await h.audits()).slice(before).map((e) => `${e.tool}:${e.outcome}`);
    expect(tools.filter((t) => t === "eval.set.list:succeeded")).toHaveLength(1);
    expect(tools.filter((t) => t === "eval.run.start:succeeded")).toHaveLength(1);
    expect(tools).toContain("eval.run.list:succeeded");
    expect(tools).toContain("eval.run.cancel:refused");
    expect(tools.filter((t) => t === "eval.run.get:succeeded").length).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it("refuse bad input and an unknown run with the shared codes", async () => {
    const op = await signInOperator(h);
    expect(await code(await call(h, op, "POST", "/api/evals/runs", { set: "Bad Name" }))).toBe(
      "bad-input",
    );
    expect(await code(await call(h, op, "POST", "/api/evals/runs", {}))).toBe("bad-input");
    expect((await call(h, op, "GET", "/api/evals/runs?limit=0")).status).toBe(400);
    expect(await code(await call(h, op, "GET", "/api/evals/runs/nope"))).toBe("not-found");
  });
});
