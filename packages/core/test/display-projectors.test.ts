// T003 (spec 039): the nine projectors. AC #2: every scalar a payload carries occurs in the
// stored result. Columns and filter are checked against the result; limits cap with a cap line.
import {
  displayPartSchema,
  ENTITY_MAX_FACTS,
  LOG_MAX_LINES,
  type Scalar,
  TABLE_MAX_ROWS,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  backupFlagStat,
  backupSizeChart,
  DisplayInputError,
  type DisplaySource,
  flattenDeep,
  getBackupSubjectDisplay,
  getPlanDisplay,
  getTaskLogDisplay,
  getVmDisplay,
  listBackupsDisplay,
  listNodesDisplay,
  listPlansDisplay,
  listSnapshotsDisplay,
  listVmsDisplay,
  type OperationDisplay,
  planFlowDiagram,
  planStatusStat,
  projectDiff,
  resolveKind,
  vmGraphDiagram,
  vmStateStat,
} from "../src/app/operations/index.js";

const vm = (vmid: number) => ({
  node: "node-a",
  vmid,
  name: `vm-example-${vmid}`,
  status: vmid % 2 === 0 ? "running" : "stopped",
  lock: null,
  cpu: { used: 0.25, count: 2 },
  memory: { used: 1024, max: 4096 },
  disk: { used: null, max: 32768 },
  uptimeSec: 3600,
  observedAt: "2026-12-10T10:00:00.000Z",
});
const backup = {
  id: "bk-1",
  sourceName: "store-a",
  subject: "vm:101",
  at: "2026-12-10T02:00:00.000Z",
  outcome: "ok",
  sizeBytes: 1000,
  verification: { state: "verified", reason: null, checkedAt: null },
};
const subjectState = (n: number) => ({
  subject: {
    key: `vm:${n}`,
    kind: "vm",
    name: `vm-example-${n}`,
    intervalHours: 24,
    graceRatio: 1.5,
    notBackedUp: false,
    origin: "inventory",
  },
  newest: backup,
  recent: [backup],
  sizeTrend: [1, 2],
  proof: { newestPassed: null, newest: null, ageDays: 4 },
  flags: ["overdue", "unproven"],
  stale: false,
});
const plan = {
  id: "urn:infra-plane:plan:00000000-0000-0000-0000-000000000001",
  version: 1,
  createdAt: "2026-12-10T10:00:00.000Z",
  action: "vm.start",
  target: { adapter: "stub", node: "node-a", vmid: 101, name: "vm-example-01" },
  vmid: 101,
  steps: [{ index: 0, kind: "vm.start", status: "pending", message: null }],
  destructive: false,
  expectedResult: "The VM is running.",
  status: "pending",
  expiresAt: "2026-12-10T11:00:00.000Z",
  outcome: null,
  outcomeMessage: null,
};

interface Case {
  readonly name: string;
  // biome-ignore lint/suspicious/noExplicitAny: cases hold projectors of any operation
  readonly display: OperationDisplay<any, any>;
  readonly result: unknown;
  readonly kind: "table" | "entity" | "log";
}
const cases: Case[] = [
  {
    name: "list_nodes",
    display: listNodesDisplay,
    kind: "table",
    result: { nodes: [{ id: "node/a", name: "node-a", status: "online" }], stale: false },
  },
  {
    name: "list_vms",
    display: listVmsDisplay,
    kind: "table",
    result: { vms: [vm(100), vm(101), vm(102)], stale: false, confirmedAt: "2026-12-10T10:00:00Z" },
  },
  {
    name: "list_snapshots",
    display: listSnapshotsDisplay,
    kind: "table",
    result: {
      vm: { vmid: 101, node: "node-a", name: "vm-example-01" },
      snapshots: [
        {
          name: "pre",
          takenAt: "2026-12-09T10:00:00.000Z",
          description: "d",
          includesMemory: false,
          parent: null,
        },
      ],
    },
  },
  {
    name: "list_plans",
    display: listPlansDisplay,
    kind: "table",
    result: { plans: [plan], nextCursor: null },
  },
  {
    name: "list_backups",
    display: listBackupsDisplay,
    kind: "table",
    result: { sources: [], subjects: [subjectState(101), subjectState(102)], readAt: null },
  },
  {
    name: "get_vm",
    display: getVmDisplay,
    kind: "entity",
    result: { vm: { ...vm(101), configDigest: "abc" } },
  },
  { name: "get_plan", display: getPlanDisplay, kind: "entity", result: plan },
  {
    name: "get_backup_subject",
    display: getBackupSubjectDisplay,
    kind: "entity",
    result: {
      subject: subjectState(101).subject,
      state: subjectState(101),
      recent: [backup],
      proofs: [],
    },
  },
  {
    name: "get_task_log",
    display: getTaskLogDisplay,
    kind: "log",
    result: {
      lines: [
        { n: 0, text: "starting", at: "2026-12-10T10:00:01.000Z" },
        { n: 1, text: "done", at: null },
      ],
      nextLine: 2,
      truncated: false,
    },
  },
];

const scalarsOf = (v: unknown, out = new Set<Scalar>()): Set<Scalar> => {
  if (v === null || typeof v !== "object") {
    out.add(v as Scalar);
  } else if (Array.isArray(v)) {
    for (const x of v) scalarsOf(x, out);
  } else {
    for (const x of Object.values(v)) scalarsOf(x, out);
  }
  return out;
};

/** Every scalar in the payload's data positions (rows, facts, pill states, lines). */
const payloadScalars = (payload: unknown): Scalar[] => {
  const p = payload as {
    rows?: Record<string, Scalar>[];
    facts?: { value: Scalar }[];
    pills?: { state: string }[];
    name?: string;
    placement?: string | null;
    lines?: { at: string | null; text: string }[];
  };
  return [
    ...(p.rows ?? []).flatMap((r) => Object.values(r)),
    ...(p.facts ?? []).map((f) => f.value),
    ...(p.pills ?? []).map((x) => x.state),
    ...(p.lines ?? []).flatMap((l) => [l.at, l.text]),
  ];
};

describe("every payload value exists in the stored result (AC #2)", () => {
  it.each(cases)("$name", ({ display, result, kind }) => {
    const stored = scalarsOf(result);
    const out = display.project(result, {});
    expect(display.defaultKind).toBe(kind);
    const values = payloadScalars(out.payload);
    expect(values.length).toBeGreaterThan(0);
    for (const v of values) expect(stored.has(v)).toBe(true);
    // The text fallback is built from the same payload.
    expect(out.fallbackText.length).toBeGreaterThan(0);
  });

  it("holds for any column choice and filter on a table", () => {
    const result = cases.find((c) => c.name === "list_vms")?.result;
    const stored = scalarsOf(result);
    const out = listVmsDisplay.project(result as never, {
      columns: ["vmid", "cpu.used", "memory.max", "disk.used", "observedAt"],
      filter: { status: "running" },
    });
    expect(out.payload).toMatchObject({ rows: [{ vmid: 100 }, { vmid: 102 }] });
    for (const v of payloadScalars(out.payload)) expect(stored.has(v)).toBe(true);
  });

  it("builds a part that parses against the contract", () => {
    for (const { display, result } of cases) {
      const out = display.project(result, {});
      const part = {
        id: "d1",
        kind: display.defaultKind,
        handle: "S1",
        caption: "x",
        payload: out.payload,
        cap: out.cap,
        fallbackText: out.fallbackText,
        asOf: "2026-12-10T10:00:00.000Z",
        openFullSize: null,
      };
      expect(displayPartSchema.safeParse(part).success).toBe(true);
    }
  });
});

describe("columns and filter", () => {
  const result = { vms: [vm(100), vm(101)] };
  it("accepts only fields the rows carry", () => {
    expect(() => listVmsDisplay.project(result, { columns: ["name", "nope"] })).toThrow(
      DisplayInputError,
    );
    expect(() => listVmsDisplay.project(result, { filter: { nope: 1 } })).toThrow(
      DisplayInputError,
    );
  });
  it("filter is equality over row fields", () => {
    const out = listVmsDisplay.project(result, { filter: { vmid: 101 } });
    expect(out.payload).toMatchObject({ rows: [{ vmid: 101, name: "vm-example-101" }] });
    expect(listVmsDisplay.project(result, { filter: { vmid: "101" } }).payload).toMatchObject({
      rows: [],
    });
  });
  it("shows the columns asked for, in order, with the known types", () => {
    const out = listVmsDisplay.project(result, { columns: ["status", "vmid", "memory.used"] });
    expect(out.payload).toMatchObject({
      columns: [
        { key: "status", type: "state" },
        { key: "vmid", type: "number" },
        { key: "memory.used", type: "number" },
      ],
    });
  });
});

describe("limits", () => {
  it("a table keeps 200 rows and names both numbers in its cap", () => {
    const vms = Array.from({ length: 1240 }, (_, i) => vm(i + 1));
    const out = listVmsDisplay.project({ vms }, {});
    expect((out.payload as { rows: unknown[] }).rows).toHaveLength(TABLE_MAX_ROWS);
    expect(out.cap).toEqual({ shown: 200, total: 1240 });
    expect(listVmsDisplay.project({ vms: vms.slice(0, 5) }, {}).cap).toBeNull();
  });
  it("a log keeps 500 lines and names both numbers in its cap", () => {
    const lines = Array.from({ length: 700 }, (_, n) => ({ n, text: `line ${n}`, at: null }));
    const out = getTaskLogDisplay.project({ lines }, {});
    expect((out.payload as { lines: unknown[] }).lines).toHaveLength(LOG_MAX_LINES);
    expect(out.cap).toEqual({ shown: 500, total: 700 });
  });
  it("a task log stored in its untrusted envelope projects like a bare one", () => {
    const lines = [{ n: 0, text: "starting", at: null }];
    const wrapped = getTaskLogDisplay.project(
      { untrusted: true, source: "task log p1", content: { lines } },
      {},
    );
    expect(wrapped).toEqual(getTaskLogDisplay.project({ lines }, {}));
    expect((wrapped.payload as { lines: unknown[] }).lines).toHaveLength(1);
  });
  it("an entity carries at most 8 facts", () => {
    for (const c of cases.filter((x) => x.kind === "entity")) {
      const out = c.display.project(c.result, {});
      expect((out.payload as { facts: unknown[] }).facts.length).toBeLessThanOrEqual(
        ENTITY_MAX_FACTS,
      );
    }
  });
});

describe("open full size", () => {
  it("links only to pages that exist", () => {
    expect(listVmsDisplay.openFullSize?.({}, {})).toBe("/");
    expect(listNodesDisplay.openFullSize?.({}, {})).toBe("/");
    expect(getVmDisplay.openFullSize?.({ vmid: 101 }, {})).toBe("/vms/101");
    expect(listSnapshotsDisplay.openFullSize?.({ vmid: 101 }, {})).toBe("/vms/101");
    expect(listPlansDisplay.openFullSize?.({}, {})).toBe("/plans");
    expect(getPlanDisplay.openFullSize?.({ planId: "urn:x:y" }, {})).toBe("/plans/urn%3Ax%3Ay");
    expect(getTaskLogDisplay.openFullSize?.({ planId: "p1" }, {})).toBe("/plans/p1");
    expect(listBackupsDisplay.openFullSize?.({}, {})).toBe("/backups");
    expect(getBackupSubjectDisplay.openFullSize?.({ key: "vm:101" }, {})).toBe("/backups/vm%3A101");
  });
});

// ------------------------------------------------------------------------ phase 2 (spec 041)

const sized = (n: number, at: string, size: number | null) => ({
  ...backup,
  id: `bk-${n}`,
  at,
  sizeBytes: size,
});
const subjectResult = {
  subject: subjectState(101).subject,
  state: subjectState(101),
  // Newest first, as the store reads them; one unsized (failed) backup is left out of the chart.
  recent: [
    sized(3, "2026-12-10T02:00:00.000Z", 3000),
    sized(2, "2026-12-09T02:00:00.000Z", 2000),
    sized(9, "2026-12-08T12:00:00.000Z", null),
    sized(1, "2026-12-08T02:00:00.000Z", 1000),
  ],
  proofs: [],
};
const vmsResult = { vms: [vm(100), vm(101), vm(102), vm(103), vm(104)], stale: false };
const backupsResult = {
  sources: [],
  subjects: [subjectState(101), subjectState(102), { ...subjectState(103), flags: [] }],
  readAt: null,
};
const planResult = {
  ...plan,
  steps: [
    { index: 0, kind: "vm.shutdown", status: "done", message: null },
    { index: 1, kind: "vm.start", status: "pending", message: null },
  ],
};

const source = (handle: string, result: unknown, operation = "get_vm"): DisplaySource => ({
  handle,
  callId: `c-${handle}`,
  operation,
  arguments: {},
  result,
  asOf: "2026-12-10T10:00:00.000Z",
  title: `${operation} · x`,
  display: getVmDisplay,
});

const countsOf = (items: unknown[], pick: (i: unknown) => string[]) => {
  const m = new Map<string, number>();
  for (const i of items) for (const k of pick(i)) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};

describe("chart (AC #2 extended)", () => {
  it("is one series of sized backups, oldest first, every value from the result", () => {
    const out = getBackupSubjectDisplay.project(subjectResult, {}, "chart");
    const payload = out.payload as {
      series: { points: { t: string; v: number }[] }[];
      threshold: unknown;
      lastValueText: string;
      table: { rows: Record<string, Scalar>[] };
    };
    const stored = scalarsOf(subjectResult);
    expect(payload.series).toHaveLength(1);
    const points = payload.series[0]?.points ?? [];
    expect(points.map((p) => p.v)).toEqual([1000, 2000, 3000]);
    for (const p of points) {
      expect(stored.has(p.t)).toBe(true);
      expect(stored.has(p.v)).toBe(true);
    }
    expect(payload.threshold).toBeNull();
    expect(payload.lastValueText).toBe("3000 bytes");
    expect(payload.table.rows).toEqual(points);
    expect(out.fallbackText).toContain("3000 bytes");
  });

  it("falls back to the default kind with fewer than two sized backups", () => {
    expect(resolveKind(getBackupSubjectDisplay, "chart", subjectResult)).toEqual({
      kind: "chart",
      supported: true,
    });
    const few = {
      ...subjectResult,
      recent: [sized(1, "2026-12-08T02:00:00.000Z", 1000)],
      state: { recent: [] },
    };
    expect(resolveKind(getBackupSubjectDisplay, "chart", few)).toEqual({
      kind: "entity",
      supported: false,
    });
    expect(backupSizeChart.supports?.(few as never)).toBe(false);
  });
});

describe("stat (AC #2 extended)", () => {
  const statsOf = (display: OperationDisplay<never, never>, result: unknown) =>
    (
      display.project(result as never, {}, "stat").payload as {
        stats: { label: string; value: number }[];
      }
    ).stats;

  it("list_vms: counts by state equal recomputed counts", () => {
    const stats = statsOf(listVmsDisplay, vmsResult);
    const expected = countsOf(vmsResult.vms, (v) => [(v as { status: string }).status]);
    expect(Object.fromEntries(stats.map((s) => [s.label, s.value]))).toEqual(
      Object.fromEntries(expected),
    );
  });
  it("list_plans: counts by status", () => {
    const stats = statsOf(listPlansDisplay, {
      plans: [plan, plan, { ...plan, status: "applied" }],
    });
    expect(stats).toEqual([
      { label: "pending", value: 2 },
      { label: "applied", value: 1 },
    ]);
  });
  it("list_backups: counts by flag, unflagged subjects as no flag", () => {
    const stats = statsOf(listBackupsDisplay, backupsResult);
    expect(Object.fromEntries(stats.map((s) => [s.label, s.value]))).toEqual({
      overdue: 2,
      unproven: 2,
      "no flag": 1,
    });
  });
  it("keeps at most four: the three largest, the rest summed into other", () => {
    const vms = ["a", "b", "c", "d", "e", "f"].flatMap((status, i) =>
      Array.from({ length: 6 - i }, (_, n) => ({ ...vm(i * 10 + n), status })),
    );
    const stats = statsOf(listVmsDisplay, { vms });
    expect(stats).toEqual([
      { label: "a", value: 6 },
      { label: "b", value: 5 },
      { label: "c", value: 4 },
      { label: "other", value: 3 + 2 + 1 },
    ]);
    const exactlyFour = statsOf(listVmsDisplay, {
      vms: vms.filter((v) => "abcd".includes(v.status)),
    });
    expect(exactlyFour.map((s) => s.label)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("diagram (AC #2 extended)", () => {
  const diagramOf = (display: OperationDisplay<never, never>, result: unknown) =>
    display.project(result as never, {}, "diagram");

  it("list_vms: node -> VM graph; labels, states and endpoints come from the result", () => {
    const out = diagramOf(listVmsDisplay, vmsResult);
    const p = out.payload as {
      nodes: { id: string; label: string; kind: string; state?: string }[];
      edges: { from: string; to: string; label: string }[];
      direction: string;
    };
    const stored = scalarsOf(vmsResult);
    for (const n of p.nodes) {
      expect(stored.has(n.label)).toBe(true);
      if (n.state !== undefined) expect(stored.has(n.state)).toBe(true);
    }
    const ids = new Set(p.nodes.map((n) => n.id));
    expect(p.nodes.filter((n) => n.kind === "node")).toHaveLength(1);
    expect(p.nodes.filter((n) => n.kind === "vm")).toHaveLength(5);
    expect(p.edges).toHaveLength(5);
    for (const e of p.edges) {
      expect(ids.has(e.from) && ids.has(e.to)).toBe(true);
      expect(e.label).toBe("hosts");
    }
    expect(p.direction).toBe("LR");
    expect(out.fallbackText).toContain("node-a hosts vm-example-100");
  });

  it("get_plan: ordered step flow with then edges", () => {
    const p = diagramOf(getPlanDisplay, planResult).payload as {
      nodes: { id: string; label: string; state?: string }[];
      edges: { from: string; to: string; label: string }[];
    };
    expect(p.nodes.map((n) => [n.label, n.state])).toEqual([
      ["vm.shutdown", "done"],
      ["vm.start", "pending"],
    ]);
    expect(p.edges).toEqual([{ from: p.nodes[0]?.id, to: p.nodes[1]?.id, label: "then" }]);
  });

  it("caps at 60 nodes with a cap line and drops edges to cut nodes", () => {
    const vms = Array.from({ length: 100 }, (_, i) => vm(i + 1));
    const out = diagramOf(listVmsDisplay, { vms });
    const p = out.payload as { nodes: unknown[]; edges: { to: string }[] };
    expect(p.nodes).toHaveLength(60);
    expect(out.cap).toEqual({ shown: 60, total: 101 });
    expect(p.edges).toHaveLength(59);
  });

  it("an operation lists only the extra kinds it supports", () => {
    expect(listVmsDisplay.kinds).toEqual(["table", "stat", "diagram"]);
    expect(listBackupsDisplay.kinds).toEqual(["table", "stat"]);
    expect(listPlansDisplay.kinds).toEqual(["table", "stat"]);
    expect(getBackupSubjectDisplay.kinds).toEqual(["entity", "chart"]);
    expect(getPlanDisplay.kinds).toEqual(["entity", "diagram"]);
    expect(resolveKind(listNodesDisplay, "diagram", {})).toEqual({
      kind: "table",
      supported: false,
    });
  });
});

describe("diff (AC #2 extended)", () => {
  const a = source("S1", { vm: { ...vm(101), configDigest: "abc", tags: ["x", "y"] } });
  const b = source("S2", {
    vm: {
      ...vm(101),
      status: "running",
      uptimeSec: 7200,
      configDigest: "abc",
      tags: ["x"],
      extra: true,
    },
  });

  it("lists changed keys with - from the older and + from the newer; counts unchanged", () => {
    const out = projectDiff(a, b);
    const p = out.payload as {
      lines: { sign: "-" | "+"; key: string; value: Scalar; text: string }[];
      unchanged: number;
      left: { handle: string };
      right: { handle: string };
    };
    expect(p.left.handle).toBe("S1");
    expect(p.right.handle).toBe("S2");
    expect(p.lines.map((l) => l.text)).toEqual([
      "+ vm.extra: true",
      "- vm.status: stopped",
      "+ vm.status: running",
      "- vm.tags.1: y",
      "- vm.uptimeSec: 3600",
      "+ vm.uptimeSec: 7200",
    ]);
    // Every line's value occurs in the result of its own side.
    const left = flattenDeep(a.result);
    const right = flattenDeep(b.result);
    for (const l of p.lines) expect((l.sign === "-" ? left : right).get(l.key)).toBe(l.value);
    const same = [...left].filter(([k, v]) => right.has(k) && right.get(k) === v).length;
    expect(p.unchanged).toBe(same);
    expect(same).toBeGreaterThan(0);
    expect(out.cap).toBeNull();
    expect(out.fallbackText).toContain("unchanged fields omitted");
  });

  it("caps at 400 lines, naming shown and total", () => {
    const big = (n: number) => ({ rows: Array.from({ length: 300 }, (_, i) => ({ v: i + n })) });
    const out = projectDiff(source("S1", big(0)), source("S2", big(1000)));
    expect((out.payload as { lines: unknown[] }).lines).toHaveLength(400);
    expect(out.cap).toEqual({ shown: 400, total: 600 });
  });
});
