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
  DisplayInputError,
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
