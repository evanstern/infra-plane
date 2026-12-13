// The dependency map's layout (spec 055, research R5): five fixed columns and straight lines, no
// graph-layout library. Pure: the component draws what this returns.
import type { DependencyEdge, DependencyGraphView } from "@infra-plane/contracts";

export const MAP_COLUMNS = [
  { kind: "node", label: "Nodes" },
  { kind: "vm", label: "VMs" },
  { kind: "host", label: "Runtime hosts" },
  { kind: "stack", label: "Stacks" },
  { kind: "service", label: "Services" },
] as const;

/** Geometry in pixels; the component uses the same numbers for the buttons and the SVG. */
export const MAP_GEOMETRY = { colWidth: 168, gap: 72, rowHeight: 36, rowPitch: 44 } as const;

export interface MapEntity {
  key: string;
  kind: string;
  name: string;
}

export interface MapLine {
  from: string;
  to: string;
  relation: DependencyEdge["relation"];
  via: string | null;
  /** Shared volumes and networks and declared links are dashed; placement is solid. */
  dashed: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Both ends are in one column: the line bows out to the right. */
  sameColumn: boolean;
}

export interface MapLayout {
  columns: { kind: string; label: string; entities: MapEntity[] }[];
  lines: MapLine[];
  width: number;
  height: number;
}

const SOLID = new Set<DependencyEdge["relation"]>(["runs-on", "placed-on"]);
const SYMMETRIC = new Set<DependencyEdge["relation"]>(["mounts-volume", "joins-network"]);

/**
 * Every entity with an edge, once, in its column; rows sorted by parent, then name. `include` adds
 * entities that must show even with no edge (the knowledge graph's focus, spec 132).
 */
export function layoutMap(graph: DependencyGraphView, include?: ReadonlySet<string>): MapLayout {
  const { colWidth, gap, rowHeight, rowPitch } = MAP_GEOMETRY;
  const touched = new Set<string>(include);
  const parentOf = new Map<string, string>();
  for (const e of graph.edges) {
    touched.add(e.from);
    touched.add(e.to);
    if ((e.relation === "runs-on" || e.relation === "placed-on") && !parentOf.has(e.from)) {
      parentOf.set(e.from, e.to);
    }
  }
  const columns = MAP_COLUMNS.map((c) => ({
    kind: c.kind as string,
    label: c.label as string,
    entities: graph.entities
      .filter((x) => x.kind === c.kind && touched.has(x.key))
      .map((x): MapEntity => ({ key: x.key, kind: x.kind, name: x.name }))
      .sort(
        (a, b) =>
          (parentOf.get(a.key) ?? "").localeCompare(parentOf.get(b.key) ?? "") ||
          a.name.localeCompare(b.name),
      ),
  }));
  const where = new Map<string, { col: number; row: number }>();
  columns.forEach((c, col) => {
    c.entities.forEach((x, row) => {
      where.set(x.key, { col, row });
    });
  });
  const seen = new Set<string>();
  const lines: MapLine[] = [];
  for (const e of graph.edges) {
    const a = where.get(e.from);
    const b = where.get(e.to);
    if (!a || !b) continue;
    const pair = SYMMETRIC.has(e.relation) ? [e.from, e.to].sort().join("|") : `${e.from}|${e.to}`;
    const id = `${pair}|${e.relation}|${e.via ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const left = (col: number) => col * (colWidth + gap);
    const midY = (row: number) => row * rowPitch + rowHeight / 2;
    const sameColumn = a.col === b.col;
    // Leave by the side facing the other column; a same-column line leaves and returns on the right.
    const x1 = sameColumn || a.col < b.col ? left(a.col) + colWidth : left(a.col);
    const x2 = sameColumn || b.col < a.col ? left(b.col) + colWidth : left(b.col);
    lines.push({
      from: e.from,
      to: e.to,
      relation: e.relation,
      via: e.via,
      dashed: !SOLID.has(e.relation),
      x1,
      y1: midY(a.row),
      x2,
      y2: midY(b.row),
      sameColumn,
    });
  }
  const rows = Math.max(0, ...columns.map((c) => c.entities.length));
  return {
    columns,
    lines,
    width: MAP_COLUMNS.length * colWidth + (MAP_COLUMNS.length - 1) * gap,
    height: Math.max(0, rows * rowPitch - (rowPitch - rowHeight)),
  };
}

/** `/estate/map?focus=<key>`: the map in Documents mode on one entity (spec 132). */
export const mapAddress = (key: string): string => `/estate/map?focus=${encodeURIComponent(key)}`;
