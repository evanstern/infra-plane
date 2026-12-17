// Spec 118 and 119 over HTTP: the runbook routes against the demo document source. The walk is the
// demo runbook on the stopped VM 9004 (a snapshot, which leaves the VM as it was, then one host
// command through the fake adapter, each through a plan).
import {
  planOutputViewSchema,
  runbookListSchema,
  runbookRunSchema,
  runbookRunsSchema,
  runbookStepResultSchema,
  runbookViewSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
/** The same demo with IP_RUNBOOK_COMMANDS unset: host commands are off. */
let off: Harness;
beforeAll(async () => {
  h = await startHarness({
    configEnv: { IP_FAKE_SOURCE: "true", IP_RUNBOOK_COMMANDS: "fake" },
  });
  off = await startHarness({ configEnv: { IP_FAKE_SOURCE: "true" } });
});
afterAll(async () => {
  await h.close();
  await off.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}

const signInOperator = async (harness: Harness = h): Promise<Operator> => {
  const r = await signIn(harness, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await harness.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const callOn = (harness: Harness, op: Operator, method: string, path: string, json?: unknown) => {
  const headers = new Headers({ cookie: `ip_session=${op.cookie}`, origin: ORIGIN });
  if (method !== "GET") headers.set("x-csrf-token", op.csrf);
  if (json !== undefined) headers.set("content-type", "application/json");
  return harness.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};
const call = (op: Operator, method: string, path: string, json?: unknown) =>
  callOn(h, op, method, path, json);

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

  it("lists the demo runbook with four runnable steps and one invalid", async () => {
    const op = await signInOperator();
    const res = await call(op, "GET", "/api/runbooks");
    expect(res.status).toBe(200);
    const list = runbookListSchema.parse(await res.json());
    const rb = list.runbooks.find((r) => r.id === RUNBOOK);
    expect(rb).toMatchObject({ runnableSteps: 4, invalidSteps: 1, lastRun: null });
  });

  it("reads the parsed runbook", async () => {
    const op = await signInOperator();
    const res = await call(op, "GET", `/api/runbooks/get?id=${enc(RUNBOOK)}`);
    const v = runbookViewSchema.parse(await res.json());
    expect(v.params.map((p) => p.name)).toEqual(["entity", "snapshot"]);
    const cells = v.segments.flatMap((s) => (s.kind === "cell" ? [s.cell] : []));
    expect(cells.map((c) => c.valid)).toEqual([true, true, true, true, false]);
    expect(cells[3]).toMatchObject({
      kind: "command",
      host: "{{entity}}",
      timeoutSec: 30,
      effect: "change",
    });
    expect(v.hostCommands).toBe("on");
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
    expect(run.steps.map((s) => s.state)).toEqual([
      "pending",
      "pending",
      "pending",
      "pending",
      "skipped",
    ]);
    expect(run.steps[3]).toMatchObject({ kind: "command", host: "vm:9004", blocked: null });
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
    expect(done.state).toBe("open");

    // The command step previews host, account and exact text; nothing is planned until confirmed.
    const cmdPreview = runbookStepResultSchema.parse(
      await (await call(op, "POST", `${base}/step`, {})).json(),
    );
    expect(cmdPreview.preview).toMatchObject({
      operation: "host.command",
      command: { host: "vm:9004", account: "ip-runbook", timeoutSec: 30, text: "uptime" },
    });
    expect(cmdPreview.run.steps[3]?.state).toBe("pending");
    const cmdMade = runbookStepResultSchema.parse(
      await (await call(op, "POST", `${base}/step`, { confirm: true })).json(),
    );
    const cmdPlanId = cmdMade.run.steps[3]?.planId as string;
    expect(cmdMade.run.steps[3]).toMatchObject({ state: "waiting-plan", planState: "pending" });
    const cmdPlan = (await (await call(op, "GET", `/api/plans/${enc(cmdPlanId)}`)).json()) as {
      version: number;
      action: string;
      status: string;
      target: Record<string, unknown>;
      previews: { kind: string; text: string }[];
    };
    expect(cmdPlan).toMatchObject({
      action: "host.command",
      status: "pending",
      target: { kind: "host-command", entity: "vm:9004", account: "ip-runbook", runId: run.id },
    });
    expect(cmdPlan.previews[0]?.text).toContain("uptime");
    expect(
      (
        await call(op, "POST", `/api/plans/${enc(cmdPlanId)}/approve`, {
          planVersion: cmdPlan.version,
        })
      ).status,
    ).toBe(200);
    expect(
      (await call(op, "POST", `/api/plans/${enc(cmdPlanId)}/apply`, { waitSec: 30 })).status,
    ).toBe(200);
    const finished = runbookRunSchema.parse(await (await call(op, "GET", base)).json());
    expect(finished.steps[3]).toMatchObject({
      state: "succeeded",
      exitCode: 0,
      account: "ip-runbook",
      planState: "applied",
    });
    expect(finished.steps[3]?.stdout).toContain("load average");
    expect(finished.state).toBe("finished");
    // The plan page reads the command's output from its own route (spec 148): stdout, stderr and
    // the exit code, for the operator only. The plan view itself never holds it.
    const outRes = await call(op, "GET", `/api/plans/${enc(cmdPlanId)}/output`);
    expect(outRes.status).toBe(200);
    const output = planOutputViewSchema.parse(await outRes.json());
    expect(output.run).toMatchObject({ planId: cmdPlanId, exitCode: 0, account: "ip-runbook" });
    expect(output.run?.stdout).toContain("load average");
    expect(output.run?.stderr).toBe("");
    const planAfter = JSON.stringify(
      await (await call(op, "GET", `/api/plans/${enc(cmdPlanId)}`)).json(),
    );
    expect(planAfter).not.toContain("load average");
    // An agent key reads no output; a plan of another action has none; the read audit holds none.
    expect((await h.app.request(`/api/plans/${enc(cmdPlanId)}/output`)).status).toBe(401);
    const snapshotPlan = planId;
    expect(
      planOutputViewSchema.parse(
        await (await call(op, "GET", `/api/plans/${enc(snapshotPlan)}/output`)).json(),
      ).run,
    ).toBeNull();
    expect(
      JSON.stringify((await h.audits()).filter((e) => e.tool === "get_plan_output")),
    ).not.toContain("load average");
    // The audit entry of the apply names the host and carries no output.
    const applyEntries = (await h.audits()).filter((e) => e.planId === cmdPlanId);
    expect(applyEntries.map((e) => e.tool)).toContain("apply_change.intent");
    expect(JSON.stringify(applyEntries)).not.toContain("load average");

    const tools = (await h.audits()).slice(before).map((e) => e.tool);
    expect(tools).toContain("runbook.run.started");
    expect(tools).toContain("runbook.run.finished");
    expect(tools.filter((t) => t === "runbook.run.start")).toHaveLength(1);
  });

  it("refuses to plan a host command outside a runbook run, and offers no way for an agent", async () => {
    const op = await signInOperator();
    const res = await call(op, "POST", "/api/plans", {
      action: "host.command",
      host: "vm:9004",
      params: { command: "id", timeoutSec: 5, runId: "x", stepIndex: 0 },
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error?: { code?: string } }).error?.code).toBe("unsupported");
  });

  it("with host commands off, the command step says so and nothing is planned", async () => {
    const op = await signInOperator(off);
    const start = await callOn(off, op, "POST", "/api/runbooks/runs", {
      runbookId: RUNBOOK,
      params: { entity: "vm:9004" },
    });
    const run = runbookRunSchema.parse(await start.json());
    expect(run.steps[3]?.blocked).toMatch(/host commands are off/);
    const base = `/api/runbooks/runs/${enc(run.id)}`;
    // Skip the three steps before the command step, so it is the next one.
    for (const step of [0, 1, 2]) {
      const skipped = await callOn(off, op, "POST", `${base}/skip`, { step, reason: "not needed" });
      expect(skipped.status).toBe(200);
    }
    const view = runbookViewSchema.parse(
      await (await callOn(off, op, "GET", `/api/runbooks/get?id=${enc(RUNBOOK)}`)).json(),
    );
    expect(view.hostCommands).toBe("off");
    const res = await callOn(off, op, "POST", `${base}/step`, { step: 3, confirm: true });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toMatch(/host commands are off/);
    const plans = await off.app.request("/api/plans", {
      headers: { cookie: `ip_session=${op.cookie}` },
    });
    const body = (await plans.json()) as { plans: { action: string }[] };
    expect(body.plans.filter((p) => p.action === "host.command")).toEqual([]);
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

  // ADR-0131, spec 154 over HTTP: one approval for a run's two commands.
  it("approves a run's two commands once and runs both, each through its own plan", async () => {
    const op = await signInOperator();
    const start = await call(op, "POST", "/api/runbooks/runs", {
      runbookId: "docs:runbook-check-disk",
      params: { entity: "vm:9004" },
    });
    expect(start.status).toBe(201);
    const run = runbookRunSchema.parse(await start.json());
    const base = `/api/runbooks/runs/${enc(run.id)}`;
    const shown = run.steps.map((s) => ({
      step: s.index,
      commandSha256: s.command?.commandSha256 ?? "",
      host: s.command?.host ?? "",
      account: s.command?.account ?? "",
    }));
    expect(shown.map((f) => f.host)).toEqual(["vm:9004", "vm:9004"]);

    // What is not what was shown is refused; an agent key never reaches the route.
    const wrong = shown.map((f, i) => (i === 0 ? { ...f, commandSha256: "0".repeat(64) } : f));
    expect((await call(op, "POST", `${base}/approval`, { fingerprints: wrong })).status).toBe(422);
    const agentRes = await h.app.request(`${base}/approval`, {
      method: "POST",
      headers: { authorization: "Bearer ip_agent_nope", "content-type": "application/json" },
      body: JSON.stringify({ fingerprints: shown }),
    });
    expect(agentRes.status).toBe(401);

    const ok = await call(op, "POST", `${base}/approval`, { fingerprints: shown });
    expect(ok.status).toBe(200);
    const approved = runbookRunSchema.parse(await ok.json());
    expect(approved.approval).toMatchObject({ state: "live" });
    expect(approved.approval?.covers).toHaveLength(2);

    // Without the operator's press a covered step only previews; with it both run.
    const ran = runbookStepResultSchema.parse(
      await (
        await call(op, "POST", `${base}/step`, { toNextWrite: true, useRunApproval: true })
      ).json(),
    );
    expect(ran.run.state).toBe("finished");
    expect(ran.run.steps.map((s) => [s.state, s.exitCode])).toEqual([
      ["succeeded", 0],
      ["succeeded", 0],
    ]);
    expect(ran.run.steps.every((s) => s.approvedWithRun !== null)).toBe(true);
    const planId = ran.run.steps[0]?.planId ?? "";
    const plan = (await (await call(op, "GET", `/api/plans/${enc(planId)}`)).json()) as {
      approval: { via?: string; runApprovalId?: string } | null;
    };
    expect(plan.approval).toMatchObject({
      via: "runbook-run",
      runApprovalId: approved.approval?.id,
    });
    const tools = (await h.audits()).map((a) => a.tool);
    expect(tools).toContain("runbook.run.approved");
    expect(tools).toContain("runbook.run.approve");
  });

  it("a client cannot name the runbook-run approval itself on a plan", async () => {
    const op = await signInOperator();
    const res = await call(op, "POST", "/api/plans/urn:infra-plane:plan:x/approve", {
      planVersion: 1,
      via: "runbook-run",
    });
    expect(res.status).toBe(400);
  });
});
