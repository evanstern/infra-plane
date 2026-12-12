// Spec 073 T007: `drift.detected` gains config evidence, the new `iac.drifted` kind, `get_drift`
// carries the last check and the workspaces, and `list_drift_checks` lists summaries.
import type { DriftCheckView, DriftReport, StackDrift } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import { inboxItemJson } from "../src/app/inbox/views.js";
import type { InboxItem } from "../src/domain/inbox.js";
import {
  type AuditInput,
  createDriftCheckService,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { ago, ctxOf, HOUR } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const H1 = "docker-example-01";
const NOW = new Date("2026-12-12T12:00:00.000Z");

const stack = (name: string, running: "in-sync" | "drifted"): StackDrift => ({
  host: H1,
  stack: name,
  declared: "in-sync",
  onHost: null,
  running,
  findings:
    running === "drifted"
      ? [
          {
            kind: "image-differs",
            unit: "web",
            declared: "web:1",
            actual: "web:2",
            sourceId: "repo",
          },
        ]
      : [],
  units: [],
});

const report = (stacks: StackDrift[]): DriftReport => ({
  stacks,
  sources: [
    {
      id: "repo",
      adapter: "fake",
      role: "declared",
      ok: true,
      error: null,
      readAt: NOW.toISOString(),
    },
  ],
  readAt: ago(2 * HOUR).toISOString(),
});

const checkOf = (over: Partial<DriftCheckView> = {}): DriftCheckView => ({
  id: "drift-check:3",
  startedAt: NOW.toISOString(),
  finishedAt: NOW.toISOString(),
  outcome: "succeeded",
  scheduleRunId: "run-1",
  error: null,
  stacks: [],
  workspaces: [],
  reconcile: [],
  ...over,
});

const configStack = (
  name: string,
  state: "drifted" | "in-sync" | "not-checked",
  skipped = null as null | "deploying",
) => ({
  key: `${H1}/${name}`,
  stack: stack(name, "in-sync"),
  config: { state, reason: null, diff: state === "drifted" ? "-a\n+b\n" : null, revision: "r1" },
  skipped,
});

const kindOf = (id: string) => {
  const k = INBOX_KINDS.find((x) => x.id === id);
  if (!k) throw new Error(`no kind ${id}`);
  return k;
};
const collect = async (id: string, over: Parameters<typeof ctxOf>[0]) =>
  [...(await kindOf(id).collect(ctxOf(over)))] as InboxItem[];

describe("drift.detected with config evidence", () => {
  it("marks stack rows as stack evidence and adds a config row for a stack the check found drifted", async () => {
    const items = await collect("drift.detected", {
      drift: report([stack("shop", "drifted")]),
      driftCheck: checkOf({ stacks: [configStack("shop", "drifted")] }),
    });
    expect(items).toHaveLength(1);
    const item = items[0] as InboxItem;
    expect(item.evidence.map((e) => e.kind)).toEqual(["stack", "config"]);
    expect(item.evidence[1]).toMatchObject({
      fact: "Config management: check mode shows a change at revision r1",
      source: "drift check: config",
      stale: false,
    });
    expect(item.evidence[1]?.at.toISOString()).toBe(NOW.toISOString());
    expect(item.rankReason).toContain("stack and config evidence");
    // The wire row carries the kind; the diff itself is not in the item.
    const wire = inboxItemJson(item);
    expect(wire.evidence.map((e) => e.kind)).toEqual(["stack", "config"]);
    expect(JSON.stringify(wire)).not.toContain("+b");
  });

  it("raises an item for a stack drifted by config alone, titled for its last deploy", async () => {
    const items = await collect("drift.detected", {
      drift: report([stack("shop", "in-sync")]),
      driftCheck: checkOf({ stacks: [configStack("shop", "drifted")] }),
    });
    expect(items.map((i) => i.id)).toEqual([`drift.detected:${H1}/shop`]);
    expect(items[0]?.title).toBe("Stack shop differs from its last deploy");
    expect(items[0]?.evidence.map((e) => e.kind)).toEqual(["config"]);
    expect(items[0]?.rankReason).toContain("config evidence");
  });

  it("ignores a skipped stack and one whose config is in sync or not checked", async () => {
    const items = await collect("drift.detected", {
      drift: report([stack("a", "in-sync"), stack("b", "in-sync"), stack("c", "in-sync")]),
      driftCheck: checkOf({
        stacks: [
          configStack("a", "drifted", "deploying"),
          configStack("b", "in-sync"),
          configStack("c", "not-checked"),
        ],
      }),
    });
    expect(items).toEqual([]);
  });

  it("changes the fingerprint when the config finding changes, and is unchanged without a check", async () => {
    const base = { drift: report([stack("shop", "drifted")]) };
    const without = (await collect("drift.detected", base))[0];
    const withCheck = (
      await collect("drift.detected", {
        ...base,
        driftCheck: checkOf({ stacks: [configStack("shop", "drifted")] }),
      })
    )[0];
    expect(without?.fingerprint).not.toBe(withCheck?.fingerprint);
    expect(without?.evidence.map((e) => e.kind)).toEqual(["stack"]);
  });
});

describe("iac.drifted", () => {
  const ws = (id: string, state: "drifted" | "in-sync" | "failed") => ({
    id,
    state,
    errorWord: state === "failed" ? ("timeout" as const) : null,
    resources:
      state === "drifted"
        ? [
            {
              addr: "example_vm.web",
              action: "update",
              attributes: ["memory", "(sensitive)"],
              sensitive: true,
            },
            { addr: "example_vm.db", action: "delete", attributes: [], sensitive: false },
          ]
        : [],
    detailsUnavailable: false,
  });

  it("is registered in This week, after drift.detected", () => {
    expect(kindOf("iac.drifted").group).toBe("this-week");
    const ids = INBOX_KINDS.map((k) => k.id);
    expect(ids.indexOf("iac.drifted")).toBe(ids.indexOf("drift.detected") + 1);
  });

  it("collects nothing without a check, and nothing for in-sync or failed workspaces", async () => {
    expect(await collect("iac.drifted", {})).toEqual([]);
    expect(
      await collect("iac.drifted", {
        driftCheck: checkOf({ workspaces: [ws("a", "in-sync"), ws("b", "failed")] }),
      }),
    ).toEqual([]);
  });

  it("is one item per drifted workspace, with resource names as evidence and a link to the report", async () => {
    const items = await collect("iac.drifted", {
      driftCheck: checkOf({ workspaces: [ws("compute", "drifted"), ws("network", "in-sync")] }),
    });
    expect(items).toHaveLength(1);
    const item = items[0] as InboxItem;
    expect(item).toMatchObject({
      id: "iac.drifted:compute",
      kind: "iac.drifted",
      group: "this-week",
      pill: { family: "Drift", state: "drifted" },
      entity: { kind: "iac-workspace", id: "compute", name: "compute" },
      action: { href: "/estate/reports/drift#infrastructure" },
      report: { href: "/estate/reports/drift#infrastructure" },
    });
    expect(item.evidence.map((e) => e.fact)).toEqual([
      "example_vm.web: update (memory, (sensitive))",
      "example_vm.db: delete",
    ]);
    expect(item.evidence.every((e) => e.source === "iac: compute")).toBe(true);
    expect(item.note).toMatch(/not reconciled/);
  });

  it("says so when the plan gave no details", async () => {
    const w = { ...ws("compute", "drifted"), resources: [], detailsUnavailable: true };
    const [item] = await collect("iac.drifted", { driftCheck: checkOf({ workspaces: [w] }) });
    expect(item?.evidence[0]?.fact).toBe("The plan found drift but gave no details");
  });
});

const valueOf = <T>(r: { kind: string } & Record<string, unknown>): T => {
  if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
  return r.value as T;
};

describe("operations", () => {
  const setup = async () => {
    const store = createMiniStore();
    const driftChecks = createDriftCheckService({
      store,
      clock: () => NOW,
      drift: { report: async () => report([stack("shop", "drifted")]) },
      iac: [
        {
          describe: () => ({
            id: "iac",
            kind: "fake",
            workspaces: [{ id: "compute", adapter: "fake" }],
          }),
          checkDrift: async () => ({
            id: "compute",
            state: "drifted",
            errorWord: null,
            resources: [
              {
                addr: "example_vm.web",
                action: "update",
                attributes: ["memory"],
                sensitive: false,
              },
            ],
            detailsUnavailable: false,
          }),
        },
      ],
    });
    const drift = {
      report: async () => report([stack("shop", "drifted")]),
      stack: async () => null,
    };
    const entries: AuditInput[] = [];
    const services = {
      audit: {
        record: async (input: AuditInput) => {
          entries.push(input);
          return input as never;
        },
      },
      drift,
      driftChecks,
    } as unknown as OperationServices;
    const call = (op: string, input: unknown) =>
      invokeOperation(operationRegistry, op, input, {
        services,
        actor: { kind: "agent", keyId: "k1" } as never,
        surface: "mcp",
      });
    return { call, driftChecks, services };
  };

  it("get_drift carries lastCheck and workspaces once a check has run", async () => {
    const { call, driftChecks } = await setup();
    const before = valueOf<DriftReport>(await call("get_drift", {}));
    expect(before.lastCheck).toBeNull();
    expect(before.workspaces).toEqual([]);

    const check = await driftChecks.run();
    const after = valueOf<DriftReport>(await call("get_drift", {}));
    expect(after.lastCheck).toEqual({
      id: check.id,
      finishedAt: check.finishedAt,
      outcome: "succeeded",
    });
    expect(after.workspaces?.[0]).toMatchObject({ id: "compute", state: "drifted" });
    expect(after.stacks).toHaveLength(1);
  });

  it("list_drift_checks is a read operation in the default agent set, offered only with the service", async () => {
    const op = operationRegistry.get("list_drift_checks");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "driftChecks", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_drift_checks");
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("list_drift_checks");
    expect(ids(portFeatures({ hypervisor: hv, driftChecks: {} as never }))).toContain(
      "list_drift_checks",
    );
  });

  it("list_drift_checks returns summaries, newest first, and never starts a check", async () => {
    const { call, driftChecks } = await setup();
    expect(valueOf(await call("list_drift_checks", {}))).toEqual({ checks: [] });
    await driftChecks.run();
    await driftChecks.run();
    const res = valueOf<{
      checks: { id: string; stacksDrifted: number; workspacesDrifted: number }[];
    }>(await call("list_drift_checks", { limit: 1 }));
    expect(res.checks).toHaveLength(1);
    expect(res.checks[0]).toMatchObject({
      id: "drift-check:2",
      stacksDrifted: 1,
      workspacesDrifted: 1,
    });
    expect(await driftChecks.list()).toHaveLength(2);
    expect((await call("list_drift_checks", { limit: 0 })).kind).toBe("invalid");
  });

  it("refuses cleanly when no check service is wired", async () => {
    const { services } = await setup();
    const res = await invokeOperation(
      operationRegistry,
      "list_drift_checks",
      {},
      {
        services: { ...services, driftChecks: undefined } as unknown as OperationServices,
        actor: { kind: "agent", keyId: "k1" } as never,
        surface: "mcp",
      },
    );
    expect(res.kind).toBe("refused");
  });
});
