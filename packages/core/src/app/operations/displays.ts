// Projectors of the nine chat operations (spec 039, ADR-0024): each turns an operation's stored,
// redacted result into a display payload. A payload holds only values copied from the result; the
// column labels, the entity kind and the cap line are the only words the code adds.
import {
  type ChartPayload,
  ENTITY_MAX_FACTS,
  type EntityPayload,
  LOG_MAX_LINES,
  type LogCountInput,
  type LogQueryInput,
  logReportPath,
  type Scalar,
  TABLE_MAX_ROWS,
  type TableColumn,
} from "@infra-plane/contracts";
import {
  backupFlagStat,
  backupSizeChart,
  planFlowDiagram,
  planStatusStat,
  vmGraphDiagram,
  vmStateStat,
  withExtraKinds,
} from "./display-kinds.js";
import {
  DisplayInputError,
  type DisplayOptions,
  type DisplayProjection,
  type OperationDisplay,
} from "./types.js";
import { unwrapUntrusted } from "./untrusted.js";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): v is Scalar =>
  v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** The scalar fields of an object, nested objects joined with dots (three levels); arrays skipped. */
export const flattenRow = (value: unknown, prefix = "", depth = 0, out: Obj = {}): Obj => {
  if (!isObj(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    const key = prefix === "" ? k : `${prefix}.${k}`;
    if (isScalar(v)) out[key] = v;
    else if (isObj(v) && depth < 3) flattenRow(v, key, depth + 1, out);
  }
  return out;
};

const at = (value: unknown, ...path: string[]): unknown => {
  let node: unknown = value;
  for (const p of path) node = isObj(node) ? node[p] : undefined;
  return node;
};

const cell = (v: unknown): Scalar => (isScalar(v) ? v : null);
const text = (v: Scalar): string => (v === null ? "" : String(v));

// ------------------------------------------------------------------------------------ tables

interface TableSpec<I, O> {
  /** The array of rows in the result. */
  readonly rows: (result: O) => readonly unknown[];
  /** The columns shown when the request names none. */
  readonly columns: readonly TableColumn[];
  readonly openFullSize?: OperationDisplay<I, O>["openFullSize"];
}

const guessType = (rows: readonly Obj[], key: string): TableColumn["type"] => {
  const v = rows.map((r) => r[key]).find((x) => x !== null && x !== undefined);
  return typeof v === "number" ? "number" : "text";
};

const plainTable = (columns: readonly TableColumn[], rows: readonly Obj[]): string =>
  [
    columns.map((c) => c.label).join(" | "),
    ...rows.map((r) => columns.map((c) => text(cell(r[c.key]))).join(" | ")),
  ].join("\n");

const tableDisplay = <I, O>(spec: TableSpec<I, O>): OperationDisplay<I, O> => ({
  defaultKind: "table",
  kinds: ["table"],
  project(result, options) {
    const rows = spec.rows(result).map((r) => flattenRow(r));
    const known = new Set<string>(spec.columns.map((c) => c.key));
    for (const r of rows) for (const k of Object.keys(r)) known.add(k);
    for (const key of options.columns ?? []) {
      if (!known.has(key)) throw new DisplayInputError(`"${key}" is not a field of the rows`);
    }
    const filter = Object.entries(options.filter ?? {});
    for (const [key] of filter) {
      if (!known.has(key)) throw new DisplayInputError(`cannot filter on "${key}": not a field`);
    }
    const kept = rows.filter((r) => filter.every(([k, v]) => r[k] === v));
    const columns: TableColumn[] =
      options.columns && options.columns.length > 0
        ? [...new Set(options.columns)].map(
            (key) =>
              spec.columns.find((c) => c.key === key) ?? {
                key,
                label: key,
                type: guessType(rows, key),
              },
          )
        : [...spec.columns];
    const shown = kept.slice(0, TABLE_MAX_ROWS);
    const out = shown.map((r) => Object.fromEntries(columns.map((c) => [c.key, cell(r[c.key])])));
    return {
      payload: { columns, rows: out },
      cap: kept.length > TABLE_MAX_ROWS ? { shown: shown.length, total: kept.length } : null,
      fallbackText: plainTable(columns, out),
    };
  },
  ...(spec.openFullSize ? { openFullSize: spec.openFullSize } : {}),
});

const col = (key: string, label: string, type: TableColumn["type"] = "text"): TableColumn => ({
  key,
  label,
  type,
});

const encode = encodeURIComponent;

export const listNodesDisplay = tableDisplay<unknown, Obj>({
  rows: (r) => (Array.isArray(r.nodes) ? r.nodes : []),
  columns: [col("name", "Node"), col("status", "Status", "state"), col("id", "Id")],
  openFullSize: () => "/",
});

const listVmsTable = tableDisplay<unknown, Obj>({
  rows: (r) => (Array.isArray(r.vms) ? r.vms : []),
  columns: [
    col("vmid", "VM", "number"),
    col("name", "Name"),
    col("node", "Node"),
    col("status", "Status", "state"),
    col("lock", "Lock"),
  ],
  openFullSize: () => "/",
});

export const listSnapshotsDisplay = tableDisplay<{ vmid: number }, Obj>({
  rows: (r) => (Array.isArray(r.snapshots) ? r.snapshots : []),
  columns: [
    col("name", "Snapshot"),
    col("takenAt", "Taken", "time"),
    col("description", "Description"),
    col("parent", "Parent"),
  ],
  openFullSize: (input) => `/vms/${input.vmid}`,
});

const listPlansTable = tableDisplay<unknown, Obj>({
  rows: (r) => (Array.isArray(r.plans) ? r.plans : []),
  columns: [
    col("id", "Plan"),
    col("action", "Action"),
    col("vmid", "VM", "number"),
    col("status", "Status", "state"),
    col("createdAt", "Created", "time"),
  ],
  openFullSize: () => "/plans",
});

const listBackupsTable = tableDisplay<unknown, Obj>({
  rows: (r) => (Array.isArray(r.subjects) ? r.subjects : []),
  columns: [
    col("subject.key", "Subject"),
    col("subject.name", "Name"),
    col("newest.at", "Newest", "time"),
    col("newest.outcome", "Outcome", "state"),
    col("proof.ageDays", "Proof age (days)", "number"),
  ],
  openFullSize: () => "/backups",
});

export const listVmsDisplay = withExtraKinds(listVmsTable, {
  stat: vmStateStat,
  diagram: vmGraphDiagram,
});
export const listPlansDisplay = withExtraKinds(listPlansTable, { stat: planStatusStat });
export const listBackupsDisplay = withExtraKinds(listBackupsTable, { stat: backupFlagStat });

// ------------------------------------------------------------------------------------ entities

type Pill = EntityPayload["pills"][number];
type Fact = EntityPayload["facts"][number];

const entityText = (e: EntityPayload): string =>
  [
    `${e.kind}: ${e.name}${e.placement === null ? "" : ` (${e.placement})`}`,
    ...e.pills.map((p) => `${p.label}: ${p.state}`),
    ...e.facts.map((f) => `${f.label}: ${text(f.value)}`),
  ].join("\n");

/** An entity block from named fields of the result; a fact is dropped when its path is absent. */
const entityOf = (
  kind: string,
  result: unknown,
  spec: {
    name: string[];
    placement?: string[];
    pills: readonly (readonly [label: string, path: string[]])[];
    facts: readonly (readonly [label: string, path: string[]])[];
  },
): DisplayProjection => {
  const name = at(result, ...spec.name);
  const placement = spec.placement ? at(result, ...spec.placement) : null;
  const pills: Pill[] = spec.pills.flatMap(([label, path]) => {
    const v = at(result, ...path);
    return typeof v === "string" && v !== "" ? [{ label, state: v }] : [];
  });
  const facts: Fact[] = spec.facts
    .filter(([, path]) => isScalar(at(result, ...path)))
    .slice(0, ENTITY_MAX_FACTS)
    .map(([label, path]) => ({ label, value: cell(at(result, ...path)) }));
  const payload: EntityPayload = {
    kind,
    name: typeof name === "string" || typeof name === "number" ? String(name) : kind,
    placement: typeof placement === "string" ? placement : null,
    pills,
    facts,
  };
  return { payload, cap: null, fallbackText: entityText(payload) };
};

export const getVmDisplay: OperationDisplay<{ vmid: number }, Obj> = {
  defaultKind: "entity",
  kinds: ["entity"],
  project: (r) =>
    entityOf("vm", r, {
      name: ["vm", "name"],
      placement: ["vm", "node"],
      pills: [
        ["status", ["vm", "status"]],
        ["lock", ["vm", "lock"]],
      ],
      facts: [
        ["VM id", ["vm", "vmid"]],
        ["CPU count", ["vm", "cpu", "count"]],
        ["CPU used", ["vm", "cpu", "used"]],
        ["Memory used", ["vm", "memory", "used"]],
        ["Memory max", ["vm", "memory", "max"]],
        ["Disk used", ["vm", "disk", "used"]],
        ["Disk max", ["vm", "disk", "max"]],
        ["Uptime (s)", ["vm", "uptimeSec"]],
      ],
    }),
  openFullSize: (input) => `/vms/${input.vmid}`,
};

const getBackupSubjectEntity: OperationDisplay<{ key: string }, Obj> = {
  defaultKind: "entity",
  kinds: ["entity"],
  project: (r) => {
    const base = entityOf("backup subject", r, {
      name: ["subject", "name"],
      placement: ["subject", "key"],
      pills: [],
      facts: [
        ["Kind", ["subject", "kind"]],
        ["Interval (hours)", ["subject", "intervalHours"]],
        ["Origin", ["subject", "origin"]],
        ["Newest backup", ["state", "newest", "at"]],
        ["Newest outcome", ["state", "newest", "outcome"]],
        ["Newest size (bytes)", ["state", "newest", "sizeBytes"]],
        ["Restore proof age (days)", ["state", "proof", "ageDays"]],
      ],
    });
    const flags = at(r, "state", "flags");
    const pills: Pill[] = Array.isArray(flags)
      ? flags.flatMap((f) => (typeof f === "string" ? [{ label: "flag", state: f }] : []))
      : [];
    const payload = { ...(base.payload as EntityPayload), pills };
    return { payload, cap: null, fallbackText: entityText(payload) };
  },
  openFullSize: (input) => `/backups/${encode(input.key)}`,
};

const getPlanEntity: OperationDisplay<{ planId: string }, Obj> = {
  defaultKind: "entity",
  kinds: ["entity"],
  project: (r) =>
    entityOf("plan", r, {
      name: ["action"],
      placement: ["target", "node"],
      pills: [
        ["status", ["status"]],
        ["outcome", ["outcome"]],
      ],
      facts: [
        ["Plan", ["id"]],
        ["VM id", ["target", "vmid"]],
        ["VM", ["target", "name"]],
        ["Destructive", ["destructive"]],
        ["Created", ["createdAt"]],
        ["Expires", ["expiresAt"]],
        ["Expected result", ["expectedResult"]],
        ["Outcome message", ["outcomeMessage"]],
      ],
    }),
  openFullSize: (input) => `/plans/${encode(input.planId)}`,
};

export const getBackupSubjectDisplay = withExtraKinds(getBackupSubjectEntity, {
  chart: backupSizeChart,
});
export const getPlanDisplay = withExtraKinds(getPlanEntity, { diagram: planFlowDiagram });

// ------------------------------------------------------------------------------------ logs

export const getTaskLogDisplay: OperationDisplay<{ planId: string }, Obj> = {
  defaultKind: "log",
  kinds: ["log"],
  project: (stored) => {
    // The stored result is an untrusted envelope; the lines are in its content.
    const raw = unwrapUntrusted(stored);
    const r: Obj = isObj(raw) ? raw : {};
    const all = Array.isArray(r.lines) ? r.lines : [];
    const lines = all.slice(0, LOG_MAX_LINES).flatMap((l) => {
      if (!isObj(l) || typeof l.text !== "string") return [];
      return [{ at: typeof l.at === "string" ? l.at : null, text: l.text }];
    });
    return {
      payload: { lines },
      cap: all.length > LOG_MAX_LINES ? { shown: lines.length, total: all.length } : null,
      fallbackText: lines.map((l) => (l.at === null ? l.text : `${l.at} ${l.text}`)).join("\n"),
    };
  },
  openFullSize: (input) => `/plans/${encode(input.planId)}`,
};

/** query_logs (spec 061): the store's lines as a log block, oldest first so the block ends on the newest. */
export const queryLogsDisplay: OperationDisplay<LogQueryInput, Obj> = {
  defaultKind: "log",
  kinds: ["log"],
  project: (stored) => {
    const raw = unwrapUntrusted(stored);
    const r: Obj = isObj(raw) ? raw : {};
    const all = Array.isArray(r.lines) ? r.lines : [];
    // The result is newest first; the cap keeps the newest lines.
    const lines = all
      .slice(0, LOG_MAX_LINES)
      .flatMap((l) => {
        if (!isObj(l) || typeof l.text !== "string") return [];
        return [{ at: typeof l.at === "string" ? l.at : null, text: l.text }];
      })
      .reverse();
    return {
      payload: { lines },
      cap: all.length > LOG_MAX_LINES ? { shown: lines.length, total: all.length } : null,
      fallbackText: lines.map((l) => (l.at === null ? l.text : `${l.at} ${l.text}`)).join("\n"),
    };
  },
  openFullSize: (input) => logReportPath(input),
};

/** count_logs (spec 061): the buckets as a chart; the data is the table behind it. */
export const countLogsDisplay: OperationDisplay<LogCountInput, Obj> = {
  defaultKind: "chart",
  kinds: ["chart"],
  project: (result) => {
    const points = (Array.isArray(result.buckets) ? result.buckets : []).flatMap((b) =>
      isObj(b) && typeof b.at === "string" && typeof b.count === "number"
        ? [{ t: b.at, v: b.count }]
        : [],
    );
    const last = points[points.length - 1];
    const lastValueText = last ? `${last.v} lines` : "no lines";
    const payload: ChartPayload = {
      series: [{ label: "Lines", points }],
      threshold: null,
      unit: "lines",
      lastValueText,
      table: {
        columns: [
          { key: "t", label: "Time", type: "time" },
          { key: "v", label: "Lines", type: "number" },
        ],
        rows: points.map((p) => ({ t: p.t, v: p.v })),
      },
    };
    return {
      payload,
      cap: null,
      fallbackText: [
        `Log lines over time, newest ${lastValueText}`,
        ...points.map((p) => `${p.t} | ${p.v}`),
      ].join("\n"),
    };
  },
  openFullSize: (input) => logReportPath(input),
};

/** Checks that a request's options fit the kind: columns and filter are for tables only. */
export const assertOptionsFit = (kind: string, options: DisplayOptions): void => {
  if (kind !== "table" && (options.columns !== undefined || options.filter !== undefined)) {
    throw new DisplayInputError("columns and filter apply to table blocks only");
  }
};
