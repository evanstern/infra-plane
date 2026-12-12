// Spec 073 T009: scheduled drift checks over HTTP and MCP with the demo sources: the drift.check
// job kind through a schedule, GET /api/drift-checks (+ /:id), GET /api/drift with lastCheck and
// workspaces, the reconcile switch (operator, CSRF, setting over config), one reconcile plan after
// two runs, the drift.detected and iac.drifted Inbox items, and list_drift_checks over MCP. Fake
// sources only; no tool runs and no host is contacted.
import {
  driftCheckSchema,
  driftChecksResponseSchema,
  driftReportSchema,
  inboxListSchema,
  planSchema,
  reconcileViewSchema,
  scheduleListSchema,
  scheduleRunSchema,
} from "@infra-plane/contracts";
import { createDeployRunners, createDeployService, createDriftService } from "@infra-plane/core";
import { createDemoDeployRunner } from "@infra-plane/deploy-fake";
import { createDemoDesiredState } from "@infra-plane/desired-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const enc = encodeURIComponent;
const H1 = "docker-example-01";
const SHOP = `${H1}/shop`;

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (
  h: Harness,
  op: Operator,
  method: string,
  path: string,
  opts: { json?: unknown; csrf?: boolean } = {},
) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      ...(opts.csrf === false ? {} : { "x-csrf-token": op.csrf }),
      ...(opts.json === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(opts.json === undefined ? {} : { body: JSON.stringify(opts.json) }),
  });
const mintKey = async (h: Harness, op: Operator): Promise<string> => {
  const res = await call(h, op, "POST", "/api/agent-keys", { json: { name: "drift-check-tools" } });
  return ((await res.json()) as { secret: string }).secret;
};
let rpcId = 0;
const rpc = async (h: Harness, secret: string, method: string, params: unknown) => {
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

describe("scheduled drift checks over HTTP with the demo sources", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    const clock = () => new Date();
    const desired = [createDemoDesiredState()];
    const runners = createDeployRunners([
      { runner: createDemoDeployRunner({ eventDelayMs: 0 }), stacks: ["*/shop"] },
    ]);
    h = await startHarness({
      drift: createDriftService({ sources: desired, clock }),
      deploy: { runners, desired },
      configEnv: { IP_IAC: "fake", IP_DEPLOY: "fake", IP_DESIRED_STATE: "fake" },
    });
    // The demo's earlier deploy of the shop, so its check mode has a revision to run at.
    const deploys = createDeployService({ store: h.store });
    const rec = await deploys.begin({
      host: H1,
      stack: "shop",
      revision: "shop-rev-1",
      previousRevision: null,
      runnerId: "demo-runner",
      kind: "deploy",
      planId: "urn:infra-plane:plan:demo-seed-shop",
      actor: "Demo seed",
      startedAt: new Date(Date.now() - 86_400_000).toISOString(),
    });
    await deploys.finish(rec.id, {
      outcome: "succeeded",
      finishedAt: new Date(Date.now() - 86_000_000).toISOString(),
      eventCount: 0,
      lastEvents: [],
      message: "deployed shop",
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  /** Creates the schedule once and runs it now; resolves when the run has ended. */
  let scheduleId = "";
  const runCheck = async () => {
    if (scheduleId === "") {
      const res = await call(h, op, "POST", "/api/schedules", {
        json: {
          title: "Drift check",
          jobKind: "drift.check",
          cadence: { kind: "every", n: 1, unit: "days" },
        },
      });
      expect(res.status).toBe(201);
      scheduleId = ((await res.json()) as { id: string }).id;
    }
    const res = await call(h, op, "POST", `/api/schedules/${enc(scheduleId)}/run`);
    expect(res.status).toBe(200);
    const run = scheduleRunSchema.parse(await res.json());
    await h.scheduler.idle();
    return run;
  };

  it("offers the drift.check job kind in the schedule form", async () => {
    const list = scheduleListSchema.parse(
      await (await call(h, op, "GET", "/api/schedules")).json(),
    );
    expect(list.jobKinds.map((k) => k.id)).toContain("drift.check");
  });

  it("before any run, the list is empty and the report carries no check", async () => {
    const list = driftChecksResponseSchema.parse(
      await (await call(h, op, "GET", "/api/drift-checks")).json(),
    );
    expect(list.checks).toEqual([]);
    const report = driftReportSchema.parse(await (await call(h, op, "GET", "/api/drift")).json());
    expect(report.lastCheck).toBeNull();
    expect((await call(h, op, "GET", "/api/drift-checks/drift-check:1")).status).toBe(404);
  });

  it("a scheduled run stores one check with stack, config and IaC findings", async () => {
    const run = await runCheck();
    const page = (await (
      await call(h, op, "GET", `/api/schedules/${enc(scheduleId)}/runs?limit=1`)
    ).json()) as { runs: { id: string; state: string; summary: string }[] };
    expect(page.runs[0]).toMatchObject({ id: run.id, state: "succeeded" });
    expect(page.runs[0]?.summary).toContain("IaC workspaces: 1 drifted");

    const list = driftChecksResponseSchema.parse(
      await (await call(h, op, "GET", "/api/drift-checks?limit=5")).json(),
    );
    expect(list.checks).toHaveLength(1);
    expect(list.checks[0]).toMatchObject({
      outcome: "succeeded",
      stacksDrifted: 0,
      configDrifted: 1,
      workspacesDrifted: 1,
      plansProposed: 0,
    });
    const id = list.checks[0]?.id ?? "";
    const one = driftCheckSchema.parse(
      await (await call(h, op, "GET", `/api/drift-checks/${enc(id)}`)).json(),
    );
    expect(one.scheduleRunId).toBe(run.id);
    const shop = one.stacks.find((s) => s.key === SHOP);
    expect(shop?.config.state).toBe("drifted");
    expect(shop?.config.diff).toContain("shop/web:4.2.0");
    expect(one.workspaces.map((w) => [w.id, w.state])).toEqual([
      ["network", "in-sync"],
      ["compute", "drifted"],
    ]);
    expect((await lastAudit("drift_checks.get"))?.outcome).toBe("succeeded");
    expect((await call(h, op, "GET", "/api/drift-checks?limit=0")).status).toBe(400);
    expect((await call(h, op, "GET", "/api/drift-checks/nope")).status).toBe(404);
  });

  it("GET /api/drift gains lastCheck and the workspaces", async () => {
    const report = driftReportSchema.parse(await (await call(h, op, "GET", "/api/drift")).json());
    expect(report.lastCheck).toMatchObject({ outcome: "succeeded" });
    expect(report.workspaces?.map((w) => w.id)).toEqual(["network", "compute"]);
  });

  it("the Inbox holds drift.detected with config evidence and one iac.drifted item", async () => {
    const list = inboxListSchema.parse(await (await call(h, op, "GET", "/api/inbox")).json());
    const items = list.groups.flatMap((g) => g.items);
    const shop = items.find((i) => i.id === `drift.detected:${SHOP}`);
    expect(shop?.evidence.map((e) => e.kind)).toContain("config");
    expect(items.filter((i) => i.kind === "iac.drifted").map((i) => i.id)).toEqual([
      "iac.drifted:compute",
    ]);
  });

  it("the reconcile switch is operator-only, needs CSRF, and is audited", async () => {
    const path = `/api/stacks/${enc(H1)}/shop/reconcile`;
    expect((await h.app.request(path, { method: "PUT" })).status).toBe(401);
    const noCsrf = await call(h, op, "PUT", path, { json: { enabled: true }, csrf: false });
    expect(noCsrf.status).toBe(403);
    expect((await call(h, op, "PUT", path, { json: { enabled: "yes" } })).status).toBe(400);
    expect(
      (
        await call(h, op, "PUT", `/api/stacks/${enc(H1)}/x y/reconcile`, {
          json: { enabled: true },
        })
      ).status,
    ).toBeLessThan(500);
    const before = reconcileViewSchema.parse(await (await call(h, op, "GET", path)).json());
    expect(before).toMatchObject({ stack: SHOP, effective: false, source: "off", setting: null });
    const res = await call(h, op, "PUT", path, { json: { enabled: true } });
    expect(res.status).toBe(200);
    const view = reconcileViewSchema.parse(await res.json());
    expect(view).toMatchObject({ stack: SHOP, effective: true, source: "setting" });
    expect(view.setting?.setBy).toContain("operator");
    expect((await lastAudit("reconcile.set"))?.outcome).toBe("succeeded");
  });

  it("two runs with reconcile on leave exactly one pending plan, requested by drift.check", async () => {
    await runCheck();
    await runCheck();
    const plans = (await (await call(h, op, "GET", "/api/plans?status=pending")).json()) as {
      plans: unknown[];
    };
    const mine = plans.plans
      .map((p) => planSchema.parse(p))
      .filter((p) => p.action === "stack.deploy");
    expect(mine).toHaveLength(1);
    expect(mine[0]?.params).toMatchObject({ requester: "drift.check" });
    expect(mine[0]?.status).toBe("pending");
    const latest = driftChecksResponseSchema.parse(
      await (await call(h, op, "GET", "/api/drift-checks?limit=1")).json(),
    );
    // The second run found the plan open and proposed nothing new.
    expect(latest.checks[0]?.plansProposed).toBe(0);
    // The plan waits for an operator; nothing was applied.
    expect(mine[0]?.status).not.toBe("applying");
  });

  it("list_drift_checks is offered over MCP and counts only", async () => {
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).toContain("list_drift_checks");
    expect(tools.map((t) => t.name)).not.toContain("reconcile");
    const out = await rpc(h, secret, "tools/call", {
      name: "list_drift_checks",
      arguments: { limit: 2 },
    });
    const text = JSON.stringify(out.result);
    expect(text).toContain("workspacesDrifted");
    expect(text).not.toContain("example_vm");
  });
});
