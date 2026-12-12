// T007: deploy records, the Timeline source, list_deploys, the deploy.failed Inbox kind, and the
// rule that an agent can plan a deploy but never apply one (spec 058).
import { describe, expect, it } from "vitest";
import { createDeployRunners } from "../src/app/deploy-runners.js";
import { createDeployService, type DeployService } from "../src/app/deploys.js";
import { deployFailed } from "../src/app/inbox/kinds/deploy-failed.js";
import {
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "../src/app/operations/index.js";
import {
  DEFAULT_AGENT_TOOL_SET,
  portFeatures,
  resolveToolSet,
} from "../src/app/operations/tool-sets.js";
import { createDeployEventSource } from "../src/app/timeline-deploys.js";
import { isGateError } from "../src/domain/plan.js";
import { agentCaller, makeHarness, opCaller, operator } from "./support/harness.js";
import { ctxOf } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubDeployRunner } from "./support/stub-deploy.js";
import { createStubDesired, declared } from "./support/stub-desired.js";

const H = "docker-example-01";
const begin = (svc: DeployService, over: Partial<Parameters<DeployService["begin"]>[0]> = {}) =>
  svc.begin({
    host: H,
    stack: "shop",
    revision: "rev2",
    previousRevision: "rev1",
    runnerId: "stub-runner",
    kind: "deploy",
    planId: "urn:infra-plane:plan:p1",
    actor: "Op",
    startedAt: "2026-12-12T10:00:00.000Z",
    ...over,
  });
const ev = (seq: number, text: string, kind: "line" | "task-start" | "failed" = "line") => ({
  seq,
  at: "2026-12-12T10:00:01.000Z",
  kind,
  text,
});

describe("deploy service", () => {
  it("writes a running record, updates it as events arrive, and ends it", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    const r = await begin(svc);
    expect(r.outcome).toBe("running");
    await svc.progress(r.id, { eventCount: 2, lastEvents: [ev(0, "a"), ev(1, "b")] });
    expect((await svc.list(H, "shop"))[0]).toMatchObject({ outcome: "running", eventCount: 2 });
    await svc.finish(r.id, {
      outcome: "succeeded",
      finishedAt: "2026-12-12T10:01:00.000Z",
      eventCount: 3,
      lastEvents: [ev(2, "c")],
      message: "done",
    });
    expect((await svc.list(H, "shop"))[0]).toMatchObject({
      outcome: "succeeded",
      finishedAt: "2026-12-12T10:01:00.000Z",
      eventCount: 3,
    });
    // A late progress write never reopens a finished record.
    await svc.progress(r.id, { eventCount: 1, lastEvents: [] });
    expect((await svc.list(H, "shop"))[0]?.eventCount).toBe(3);
  });

  it("lists a stack's records newest first and keeps only the last 20 events, redacted", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    await begin(svc, { startedAt: "2026-12-12T09:00:00.000Z", revision: "old" });
    const r = await begin(svc, { startedAt: "2026-12-12T11:00:00.000Z", revision: "new" });
    await begin(svc, { stack: "other", startedAt: "2026-12-12T12:00:00.000Z" });
    await svc.progress(r.id, {
      eventCount: 30,
      lastEvents: Array.from({ length: 30 }, (_, i) => ev(i, i === 29 ? "token=abc123xyz" : "x")),
    });
    const list = await svc.list(H, "shop");
    expect(list.map((d) => d.revision)).toEqual(["new", "old"]);
    expect(list[0]?.lastEvents).toHaveLength(20);
    expect(JSON.stringify(list)).not.toContain("abc123xyz");
  });

  it("reports a stack as failing only while its latest finished deploy failed", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    const fin = (id: string, outcome: "succeeded" | "failed", at: string) =>
      svc.finish(id, { outcome, finishedAt: at, eventCount: 0, lastEvents: [], message: "" });
    const a = await begin(svc, { startedAt: "2026-12-12T09:00:00.000Z" });
    await fin(a.id, "failed", "2026-12-12T09:01:00.000Z");
    const b = await begin(svc, { stack: "blog", startedAt: "2026-12-12T09:00:00.000Z" });
    await fin(b.id, "failed", "2026-12-12T09:01:00.000Z");
    const c = await begin(svc, { stack: "blog", startedAt: "2026-12-12T10:00:00.000Z" });
    await fin(c.id, "succeeded", "2026-12-12T10:01:00.000Z");
    expect((await svc.failures()).map((d) => d.stack)).toEqual(["shop"]);
  });

  it("closes a running record of a plan on recovery with a final event", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    await begin(svc);
    await svc.abandon("urn:infra-plane:plan:p1", "2026-12-12T10:05:00.000Z", "restarted");
    const [r] = await svc.list(H, "shop");
    expect(r).toMatchObject({ outcome: "failed", finishedAt: "2026-12-12T10:05:00.000Z" });
    expect(r?.lastEvents.at(-1)).toMatchObject({ kind: "failed", text: "restarted" });
  });
});

describe("deploy timeline source", () => {
  it("emits started, then succeeded or failed, for the stack's entity", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    const ok = await begin(svc, { startedAt: "2026-12-12T09:00:00.000Z" });
    await svc.finish(ok.id, {
      outcome: "succeeded",
      finishedAt: "2026-12-12T09:01:00.000Z",
      eventCount: 0,
      lastEvents: [],
      message: "",
    });
    const bad = await begin(svc, {
      startedAt: "2026-12-12T10:00:00.000Z",
      kind: "rollback",
      revision: "rev1",
    });
    await svc.finish(bad.id, {
      outcome: "failed",
      finishedAt: "2026-12-12T10:01:00.000Z",
      eventCount: 0,
      lastEvents: [],
      message: "",
    });
    const src = createDeployEventSource(svc);
    expect(src.kinds).toEqual(["deploy.started", "deploy.succeeded", "deploy.failed"]);
    const { events } = await src.list({ limit: 50 });
    expect(events.map((e) => [e.kind, e.outcome])).toEqual([
      ["deploy.failed", "failed"],
      ["deploy.started", "running"],
      ["deploy.succeeded", "ok"],
      ["deploy.started", "running"],
    ]);
    expect(events[0]).toMatchObject({
      entity: `stack:${H}/shop`,
      link: "/plans/urn%3Ainfra-plane%3Aplan%3Ap1",
    });
    expect(events[0]?.summary).toBe("Rollback of shop to rev1 failed");
    const only = await src.list({ limit: 50, kinds: ["deploy.failed"] });
    expect(only.events).toHaveLength(1);
    expect((await src.list({ limit: 50, actor: "someone" })).events).toEqual([]);
    expect((await src.list({ limit: 50, entity: "stack:other/x" as never })).events).toEqual([]);
  });

  it("names itself unreachable when the records cannot be read", async () => {
    const src = createDeployEventSource({
      all: async () => {
        throw new Error("store down");
      },
    });
    expect(await src.list({ limit: 5 })).toEqual({ events: [], unreachable: ["deploys"] });
  });
});

describe("deploy.failed inbox kind", () => {
  it("is a Cannot wait item per failed stack, evidenced by the last events", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    const r = await begin(svc);
    await svc.finish(r.id, {
      outcome: "failed",
      finishedAt: "2026-12-12T10:01:00.000Z",
      eventCount: 2,
      lastEvents: [ev(0, "TASK [start]", "task-start"), ev(1, "web unhealthy", "failed")],
      message: "",
    });
    const items = await deployFailed.collect(ctxOf({ failedDeploys: await svc.failures() }));
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item).toMatchObject({
      id: `deploy.failed:${H}/shop`,
      group: "cannot-wait",
      title: "Deploy of shop failed",
      action: { href: "/plans/urn%3Ainfra-plane%3Aplan%3Ap1" },
    });
    expect(item?.evidence.map((e) => e.fact)).toEqual(["TASK [start]", "web unhealthy"]);
    expect(await deployFailed.collect(ctxOf())).toEqual([]);
  });
});

describe("list_deploys", () => {
  const services = (deploys?: DeployService) =>
    ({
      audit: { record: async (i: unknown) => i },
      ...(deploys ? { deploys } : {}),
    }) as unknown as OperationServices;

  it("is a read operation offered only when deploys are configured", () => {
    const op = operationRegistry.get("list_deploys");
    expect(op?.effect).toBe("read");
    expect(op?.requires).toEqual({ port: "deploys", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_deploys");
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("list_deploys");
    expect(ids(portFeatures({ hypervisor: hv, deploys: {} as never }))).toContain("list_deploys");
  });

  it("answers a stack's deploys newest first", async () => {
    const svc = createDeployService({ store: createMiniStore() });
    await begin(svc);
    const r = await invokeOperation(
      operationRegistry,
      "list_deploys",
      { host: H, stack: "shop" },
      { services: services(svc), actor: { kind: "agent", keyId: "k" } as never, surface: "mcp" },
    );
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    expect((r.value as { deploys: { revision: string }[] }).deploys[0]?.revision).toBe("rev2");
  });
});

describe("agents and deploys", () => {
  it("can plan a stack deploy, and is refused when it applies the approved plan", async () => {
    const runner = createStubDeployRunner();
    const desired = createStubDesired("repo", [declared("repo", H, "shop", [["web", "x"]])]);
    desired.revisions[`${H}/shop`] = [{ revision: "r1", files: [{ path: "a", content: "x\n" }] }];
    const h = makeHarness({
      stack: {
        runners: createDeployRunners([{ runner, stacks: ["*"] }]),
        desired: [desired],
        journal: createDeployService({ store: createMiniStore() }),
      },
    });
    const p = await h.gate.planChange(agentCaller, {
      action: "stack.deploy",
      host: H,
      stack: "shop",
    });
    const a = await h.gate.approve(operator, "Op", p.id, p.version);
    try {
      await h.gate.applyChange(agentCaller, a.id);
      throw new Error("expected a refusal");
    } catch (e) {
      expect(isGateError(e) && e.code).toBe("not-operator");
    }
    expect(runner.deploys).toEqual([]);
    expect((await h.gate.applyChange(opCaller, a.id, { waitSec: 10 })).outcome).toBe("succeeded");
  });
});

describe("stack info (GET /api/deploys)", () => {
  const desiredWith = (history: boolean) => {
    const d = createStubDesired("repo", [declared("repo", H, "shop")]);
    d.revisions[`${H}/shop`] = [{ revision: "rev2", files: [] }];
    d.history = history;
    return d;
  };

  it("names the runner that serves the stack and the declared revision", async () => {
    const runner = createStubDeployRunner("stub-runner");
    const svc = createDeployService({
      store: createMiniStore(),
      runners: createDeployRunners([{ runner, stacks: [`${H}/*`] }]),
      desired: [desiredWith(true)],
    });
    expect(await svc.info(H, "shop")).toEqual({
      runner: { id: "stub-runner", kind: "stub", previews: ["compose-diff", "check-diff"] },
      declaredRevision: "rev2",
      history: true,
    });
  });

  it("reports no runner for an unserved stack and an unknown source answer as null", async () => {
    const svc = createDeployService({
      store: createMiniStore(),
      runners: createDeployRunners([]),
      desired: [createStubDesired("repo", [])],
    });
    expect(await svc.info(H, "shop")).toEqual({
      runner: null,
      declaredRevision: null,
      history: null,
    });
    expect(await createDeployService({ store: createMiniStore() }).info(H, "shop")).toMatchObject({
      runner: null,
    });
  });

  it("says when the source cannot serve an old revision", async () => {
    const svc = createDeployService({
      store: createMiniStore(),
      desired: [desiredWith(false)],
    });
    expect((await svc.info(H, "shop")).history).toBe(false);
  });
});
