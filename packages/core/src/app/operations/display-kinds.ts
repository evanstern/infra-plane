// Phase 2 display kinds (spec 041, ADR-0024): chart, stat, diagram and the server-side diff.
// Like phase 1, every value in a payload is copied from, or counted over, the stored redacted
// result(s); the only words the code adds are labels (series, units, relation names).
import {
  type ChartPayload,
  DIAGRAM_MAX_NODES,
  DIFF_MAX_LINES,
  type DiagramPayload,
  type DiffPayload,
  type Scalar,
  type ShowableKind,
  STAT_MAX,
  type StatPayload,
} from "@infra-plane/contracts";
import {
  DisplayInputError,
  type DisplayOptions,
  type DisplayProjection,
  type DisplaySource,
  type OperationDisplay,
} from "./types.js";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): v is Scalar =>
  v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const at = (value: unknown, ...path: string[]): unknown => {
  let node: unknown = value;
  for (const p of path) node = isObj(node) ? node[p] : undefined;
  return node;
};
const scalarText = (v: Scalar): string => (v === null ? "null" : String(v));

// ------------------------------------------------------------------------------------ wiring

/** What one extra kind needs: whether this result can feed it, and how to build it. */
export interface ExtraKind<O> {
  readonly supports?: (result: O) => boolean;
  readonly project: (result: O) => DisplayProjection;
}

/**
 * Adds kinds to an operation's display. `project` with an extra kind builds that kind; with none
 * (or a phase 1 kind) it is the operation's own projector, unchanged.
 */
export const withExtraKinds = <I, O>(
  base: OperationDisplay<I, O>,
  extras: Partial<Record<ShowableKind, ExtraKind<O>>>,
): OperationDisplay<I, O> => ({
  ...base,
  kinds: [...base.kinds, ...(Object.keys(extras) as ShowableKind[])],
  supports: (kind, result) => {
    const extra = extras[kind];
    return extra ? (extra.supports?.(result) ?? true) : (base.supports?.(kind, result) ?? true);
  },
  project: (result: O, options: DisplayOptions, kind?: ShowableKind) => {
    const extra = kind === undefined ? undefined : extras[kind];
    return extra ? extra.project(result) : base.project(result, options, kind);
  },
});

/** The kind a request gets: the one asked for when the display lists it and can build it. */
export const resolveKind = (
  display: OperationDisplay<never, never> | OperationDisplay<unknown, unknown>,
  asked: ShowableKind | undefined,
  result: unknown,
): { kind: ShowableKind; supported: boolean } => {
  const d = display as OperationDisplay<unknown, unknown>;
  const supported =
    asked !== undefined && d.kinds.includes(asked) && (d.supports?.(asked, result) ?? true);
  const fallback = d.kindFor?.(result) ?? d.defaultKind;
  return { kind: asked !== undefined && supported ? asked : fallback, supported };
};

// ------------------------------------------------------------------------------------ chart

/** Sized backups of a get_backup_subject result, oldest first. */
const sizedBackups = (result: unknown): { at: string; size: number }[] => {
  const recent =
    arr(at(result, "recent")).length > 0 ? at(result, "recent") : at(result, "state", "recent");
  return arr(recent)
    .flatMap((b) =>
      isObj(b) && typeof b.at === "string" && typeof b.sizeBytes === "number"
        ? [{ at: b.at, size: b.sizeBytes }]
        : [],
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
};

export const backupSizeChart: ExtraKind<Obj> = {
  supports: (r) => sizedBackups(r).length >= 2,
  project: (r) => {
    const points = sizedBackups(r).map((b) => ({ t: b.at, v: b.size }));
    const last = points[points.length - 1];
    const lastValueText = last ? `${last.v} bytes` : "";
    const payload: ChartPayload = {
      series: [{ label: "Backup size", points }],
      // The result carries no quota or threshold today; none is invented.
      threshold: null,
      unit: "bytes",
      lastValueText,
      table: {
        columns: [
          { key: "t", label: "Time", type: "time" },
          { key: "v", label: "Size (bytes)", type: "number" },
        ],
        rows: points.map((p) => ({ t: p.t, v: p.v })),
      },
    };
    return {
      payload,
      cap: null,
      fallbackText: [
        `Backup size over time (bytes), newest ${lastValueText}`,
        ...points.map((p) => `${p.t} | ${p.v}`),
      ].join("\n"),
    };
  },
};

// ------------------------------------------------------------------------------------ stat

const statProjection = (counts: Map<string, number>): DisplayProjection => {
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const stats: StatPayload["stats"] =
    sorted.length <= STAT_MAX
      ? sorted.map(([label, value]) => ({ label, value }))
      : [
          ...sorted.slice(0, STAT_MAX - 1).map(([label, value]) => ({ label, value })),
          {
            label: "other",
            value: sorted.slice(STAT_MAX - 1).reduce((n, [, v]) => n + v, 0),
          },
        ];
  return {
    payload: { stats },
    cap: null,
    fallbackText:
      stats.length === 0 ? "none" : stats.map((s) => `${s.label}: ${s.value}`).join("\n"),
  };
};

const countBy = (items: readonly unknown[], labelsOf: (item: unknown) => string[]) => {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const label of labelsOf(item)) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
};

const stringAt =
  (...path: string[]) =>
  (item: unknown): string[] => {
    const v = at(item, ...path);
    return typeof v === "string" && v !== "" ? [v] : [];
  };

/** list_vms: VMs per state. */
export const vmStateStat: ExtraKind<Obj> = {
  project: (r) => statProjection(countBy(arr(r.vms), stringAt("status"))),
};

/** list_plans: plans per status. */
export const planStatusStat: ExtraKind<Obj> = {
  project: (r) => statProjection(countBy(arr(r.plans), stringAt("status"))),
};

/** list_backups: subjects per flag; a subject with no flag counts as "no flag". */
export const backupFlagStat: ExtraKind<Obj> = {
  project: (r) =>
    statProjection(
      countBy(arr(r.subjects), (s) => {
        const flags = arr(at(s, "flags")).filter((f): f is string => typeof f === "string");
        return flags.length > 0 ? flags : ["no flag"];
      }),
    ),
};

// ------------------------------------------------------------------------------------ diagram

const diagramProjection = (
  nodes: DiagramPayload["nodes"],
  edges: DiagramPayload["edges"],
  total: number,
  direction: DiagramPayload["direction"] = "LR",
): DisplayProjection => {
  const kept = nodes.slice(0, DIAGRAM_MAX_NODES);
  const ids = new Set(kept.map((n) => n.id));
  const keptEdges = edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  const label = new Map(kept.map((n) => [n.id, n.label]));
  const payload: DiagramPayload = { nodes: kept, edges: keptEdges, direction };
  return {
    payload,
    cap: total > DIAGRAM_MAX_NODES ? { shown: kept.length, total } : null,
    fallbackText: [
      ...kept.map((n) => (n.state === undefined ? n.label : `${n.label} (${n.state})`)),
      ...keptEdges.map((e) => `${label.get(e.from)} ${e.label} ${label.get(e.to)}`),
    ].join("\n"),
  };
};

/** list_vms: node -> VM graph; VM nodes carry their state, edges say "hosts". */
export const vmGraphDiagram: ExtraKind<Obj> = {
  project: (r) => {
    const vms = arr(r.vms).filter(isObj);
    const nodeNames = [
      ...new Set(vms.flatMap((v) => (typeof v.node === "string" && v.node !== "" ? [v.node] : []))),
    ];
    const nodes: DiagramPayload["nodes"] = [
      ...nodeNames.map((name) => ({ id: `node:${name}`, label: name, kind: "node" })),
      ...vms.map((v, i) => ({
        id: `vm:${isScalar(v.vmid) ? scalarText(v.vmid) : i}`,
        label: typeof v.name === "string" ? v.name : scalarText(isScalar(v.vmid) ? v.vmid : null),
        kind: "vm",
        ...(typeof v.status === "string" ? { state: v.status } : {}),
      })),
    ];
    const edges: DiagramPayload["edges"] = vms.flatMap((v, i) =>
      typeof v.node === "string" && v.node !== ""
        ? [
            {
              from: `node:${v.node}`,
              to: `vm:${isScalar(v.vmid) ? scalarText(v.vmid) : i}`,
              label: "hosts",
            },
          ]
        : [],
    );
    return diagramProjection(nodes, edges, nodes.length);
  },
};

/** get_plan: the ordered step flow; each step is a node in its recorded status. */
export const planFlowDiagram: ExtraKind<Obj> = {
  supports: (r) => arr(r.steps).some(isObj),
  project: (r) => {
    const steps = arr(r.steps)
      .filter(isObj)
      .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0));
    const nodes: DiagramPayload["nodes"] = steps.map((s, i) => ({
      id: `step:${isScalar(s.index) ? scalarText(s.index) : i}`,
      label: typeof s.kind === "string" ? s.kind : `step ${i}`,
      kind: "step",
      ...(typeof s.status === "string" ? { state: s.status } : {}),
    }));
    const edges: DiagramPayload["edges"] = nodes.slice(1).map((n, i) => ({
      from: (nodes[i] as { id: string }).id,
      to: n.id,
      label: "then",
    }));
    return diagramProjection(nodes, edges, nodes.length);
  },
};

// ------------------------------------------------------------------------------------ diff

const DIFF_DEPTH = 8;

/** Every scalar of a result under a dotted key; arrays by index. Empty containers are skipped. */
export const flattenDeep = (
  value: unknown,
  prefix = "",
  depth = 0,
  out = new Map<string, Scalar>(),
) => {
  if (isScalar(value)) {
    if (prefix !== "") out.set(prefix, value);
  } else if (depth < DIFF_DEPTH) {
    const entries: [string, unknown][] = Array.isArray(value)
      ? value.map((v, i) => [String(i), v])
      : isObj(value)
        ? Object.entries(value)
        : [];
    for (const [k, v] of entries)
      flattenDeep(v, prefix === "" ? k : `${prefix}.${k}`, depth + 1, out);
  }
  return out;
};

const lineText = (sign: "-" | "+", key: string, value: Scalar): string =>
  `${sign} ${key}: ${scalarText(value)}`;

/**
 * The field diff of two stored results: `left` is the older (shown `-`), `right` the newer
 * (`+`). Keys equal on both sides are omitted and counted. At most 400 lines, then a cap.
 */
export const projectDiff = (left: DisplaySource, right: DisplaySource): DisplayProjection => {
  const a = flattenDeep(left.result);
  const b = flattenDeep(right.result);
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
  const lines: DiffPayload["lines"] = [];
  let unchanged = 0;
  for (const key of keys) {
    const l = a.get(key);
    const r = b.get(key);
    if (a.has(key) && b.has(key) && l === r) {
      unchanged += 1;
      continue;
    }
    if (a.has(key))
      lines.push({ sign: "-", key, value: l as Scalar, text: lineText("-", key, l as Scalar) });
    if (b.has(key))
      lines.push({ sign: "+", key, value: r as Scalar, text: lineText("+", key, r as Scalar) });
  }
  const shown = lines.slice(0, DIFF_MAX_LINES);
  const side = (s: DisplaySource) => ({ label: s.title, handle: s.handle, asOf: s.asOf });
  const payload: DiffPayload = { left: side(left), right: side(right), lines: shown, unchanged };
  return {
    payload,
    cap: lines.length > DIFF_MAX_LINES ? { shown: shown.length, total: lines.length } : null,
    fallbackText: [
      `${left.handle} (${left.asOf}) -> ${right.handle} (${right.asOf})`,
      ...shown.map((l) => l.text),
      `${unchanged} unchanged fields omitted`,
    ].join("\n"),
  };
};

/** Why two sources cannot be diffed, or null when they can. */
export const diffRefusal = (right: DisplaySource, left: DisplaySource | null): string | null => {
  if (left === null) return "no tool result with that handle in this conversation";
  if (left.handle === right.handle) return "a diff needs two different results";
  if (left.operation !== right.operation) {
    return `a diff needs two results of the same tool; ${left.handle} is ${left.operation} and ${right.handle} is ${right.operation}`;
  }
  return null;
};

export { DisplayInputError };
