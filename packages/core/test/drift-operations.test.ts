// Spec 056 T007: the get_drift operation and the drift.detected Inbox kind.
import type { DriftReport } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { InboxItem } from "../src/domain/inbox.js";
import {
  type AuditInput,
  createDriftService,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { ago, ctxOf, HOUR } from "./support/inbox-fixtures.js";
import { createStubDesired, declared } from "./support/stub-desired.js";

const H1 = "docker-example-01";
const clock = () => new Date("2026-12-12T12:00:00.000Z");

const setup = async (withDrift = true) => {
  const entries: AuditInput[] = [];
  const repo = createStubDesired("repo", [
    declared("repo", H1, "shop", [["web", "web:1"]]),
    declared("repo", H1, "calm", [["a", "a:1"]]),
  ]);
  const drift = createDriftService({ sources: [repo], clock });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    ...(withDrift ? { drift } : {}),
  } as unknown as OperationServices;
  const call = (input: unknown) =>
    invokeOperation(operationRegistry, "get_drift", input, {
      services,
      actor: { kind: "agent", keyId: "k1" } as never,
      surface: "mcp",
    });
  return { call, entries, drift };
};

describe("get_drift", () => {
  it("is a read operation that needs a configured desired-state source, in the default agent set", () => {
    const op = operationRegistry.get("get_drift");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "drift", feature: "sources" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("get_drift");
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("get_drift");
    expect(ids(portFeatures({ hypervisor: hv, drift: {} as never }))).toContain("get_drift");
  });

  it("answers the whole report, audited with no target", async () => {
    const { call, entries } = await setup();
    const r = await call({});
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as unknown as DriftReport;
    expect(out.stacks.map((s) => s.stack).sort()).toEqual(["calm", "shop"]);
    expect(out.sources).toHaveLength(1);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["get_drift", "allowed"],
      ["get_drift", "succeeded"],
    ]);
  });

  it("answers one stack, audited with the host and stack", async () => {
    const { call, entries } = await setup();
    const r = await call({ host: H1, stack: "shop" });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    expect(r.value).toMatchObject({ host: H1, stack: "shop", declared: "in-sync" });
    expect(entries[0]?.target).toEqual({ host: H1, stack: "shop" });
  });

  it("refuses an unknown stack with drift.not_found", async () => {
    const { call, entries } = await setup();
    const r = await call({ host: H1, stack: "nothing" });
    expect(r.kind).toBe("refused");
    if (r.kind !== "refused") return;
    expect(r.code).toBe("drift.not_found");
    expect(entries.at(-1)?.outcome).toBe("refused");
  });

  it("refuses a host without a stack, and a stack without a host", async () => {
    const { call } = await setup();
    for (const input of [{ host: H1 }, { stack: "shop" }]) {
      const r = await call(input);
      expect(r.kind).toBe("refused");
      if (r.kind === "refused") expect(r.code).toBe("bad-input");
    }
  });

  it("refuses cleanly when called without the service", async () => {
    const { call } = await setup(false);
    expect((await call({})).kind).toBe("refused");
  });
});

describe("drift.detected", () => {
  const drift = (
    over: Partial<DriftReport["stacks"][number]> = {},
  ): DriftReport["stacks"][number] => ({
    host: H1,
    stack: "shop",
    declared: "in-sync",
    onHost: null,
    running: "drifted",
    findings: [
      {
        kind: "image-differs",
        unit: "web",
        declared: "web:1.4",
        actual: "web:1.5",
        sourceId: "repo",
      },
      { kind: "unit-extra", unit: "cache", declared: null, actual: "redis:7", sourceId: "repo" },
    ],
    units: [],
    ...over,
  });
  const report = (stacks: DriftReport["stacks"]): DriftReport => ({
    stacks,
    sources: [
      {
        id: "repo",
        adapter: "iac-dir",
        role: "declared",
        ok: true,
        error: null,
        readAt: ago(60_000).toISOString(),
      },
    ],
    readAt: ago(2 * HOUR).toISOString(),
  });
  const kind = INBOX_KINDS.find((k) => k.id === "drift.detected");
  const collect = async (r?: DriftReport) =>
    [...(await (kind?.collect(ctxOf(r ? { drift: r } : {})) ?? []))] as InboxItem[];

  it("is registered in This week, after the check kinds", () => {
    expect(kind?.group).toBe("this-week");
    const ids = INBOX_KINDS.map((k) => k.id);
    expect(ids.indexOf("drift.detected")).toBe(ids.indexOf("check.silent") + 1);
  });

  it("collects nothing without a drift report", async () => {
    expect(await collect()).toEqual([]);
  });

  it("is one item per drifted stack, with the findings as evidence and links to the stack and the report", async () => {
    const items = await collect(
      report([
        drift(),
        drift({ stack: "calm", running: "in-sync", findings: [], declared: "in-sync" }),
        drift({
          stack: "ghost",
          declared: "in-sync",
          running: "missing",
          findings: [
            { kind: "not-running", unit: null, declared: "ghost", actual: null, sourceId: null },
          ],
        }),
        drift({ stack: "wobbly", running: "unknown", findings: [] }),
      ]),
    );
    expect(items.map((i) => i.id)).toEqual([
      `drift.detected:${H1}/shop`,
      `drift.detected:${H1}/ghost`,
    ]);
    const item = items[0] as InboxItem;
    expect(item).toMatchObject({
      kind: "drift.detected",
      group: "this-week",
      pill: { family: "Drift", state: "drifted" },
      title: "Stack shop differs from what is declared",
      entity: {
        kind: "stack",
        id: `${H1}/shop`,
        name: "shop",
        href: `/estate/stacks/${encodeURIComponent(`${H1}/shop`)}`,
      },
      action: {
        label: "Open the Changes tab",
        href: `/estate/stacks/${encodeURIComponent(`${H1}/shop`)}/changes`,
      },
      report: { label: "Drift report", href: "/estate/reports/drift" },
      since: null,
    });
    expect(item.evidence.map((e) => e.fact)).toEqual([
      "web: declared web:1.4, running web:1.5",
      "cache: running redis:7, not declared",
    ]);
    expect(item.evidence[0]?.source).toBe("drift: repo");
    expect(item.evidence.every((e) => e.stale === false)).toBe(true);
    expect(items[1]?.pill).toEqual({ family: "Drift", state: "missing" });
  });

  it("changes its fingerprint when the findings change", async () => {
    const a = (await collect(report([drift()])))[0]?.fingerprint;
    const b = (
      await collect(
        report([
          drift({
            findings: [
              {
                kind: "image-differs",
                unit: "web",
                declared: "web:1.4",
                actual: "web:1.6",
                sourceId: "repo",
              },
            ],
          }),
        ]),
      )
    )[0]?.fingerprint;
    expect(a).toBeDefined();
    expect(a).not.toBe(b);
    expect((await collect(report([drift()])))[0]?.fingerprint).toBe(a);
  });

  it("marks the evidence stale when a source could not be read", async () => {
    const r = report([drift()]);
    const stale: DriftReport = {
      ...r,
      sources: [{ ...(r.sources[0] as DriftReport["sources"][number]), ok: false, error: "gone" }],
    };
    const items = await collect(stale);
    expect(items[0]?.evidence[0]?.stale).toBe(true);
  });
});
