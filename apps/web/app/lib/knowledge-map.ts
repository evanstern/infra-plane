// The knowledge graph's layout (spec 132, ADR-0125): the dependency map's five columns, plus a
// sixth for documents. Pure: the component draws what this returns. A document sits in the last
// column; a line runs from each entity it is linked to. A link that is declared or comes from the
// catalog is solid; a guess from a search is dashed and can be hidden.
import type {
  DependencyGraphView,
  KnowledgeDocument,
  KnowledgeGraphView,
  KnowledgeLinkBasis,
} from "@infra-plane/contracts";
import {
  layoutMap,
  MAP_COLUMNS,
  MAP_GEOMETRY,
  type MapLayout,
  type MapLine,
} from "./dependency-map";

export interface KnowledgeLine extends MapLine {
  /** Where an engine edge came from; null for a dependency edge. */
  engine: string | null;
}

export interface DocumentLine {
  doc: string;
  key: string;
  basis: KnowledgeLinkBasis;
  dashed: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface KnowledgeLayout extends Omit<MapLayout, "lines"> {
  lines: KnowledgeLine[];
  documents: KnowledgeDocument[];
  docLines: DocumentLine[];
  /** Left edge of the documents column. */
  docX: number;
  /** Documents hold the same pixel pitch as the entity rows. */
  docHeight: number;
}

/** The view as the dependency map's graph shape, so layoutMap can place its entities and edges. */
const asGraph = (view: KnowledgeGraphView): DependencyGraphView => ({
  entities: view.entities,
  edges: view.edges.map((e) => ({
    from: e.from,
    to: e.to,
    relation: e.relation,
    // The map treats an engine edge as a declared link between entities.
    origin: e.origin === "engine" ? "declared" : e.origin,
    via: e.via,
  })),
  missing: view.missing,
  readAt: view.readAt,
});

/** Documents with a link shown: guesses go when `guesses` is false. */
export const visibleDocuments = (
  documents: readonly KnowledgeDocument[],
  guesses: boolean,
): KnowledgeDocument[] =>
  documents
    .map((d) => ({ ...d, links: guesses ? d.links : d.links.filter((l) => l.basis !== "search") }))
    .filter((d) => d.links.length > 0);

export function layoutKnowledge(view: KnowledgeGraphView, guesses: boolean): KnowledgeLayout {
  const { colWidth, gap, rowHeight, rowPitch } = MAP_GEOMETRY;
  const base = layoutMap(asGraph(view), new Set(view.entities.map((e) => e.key)));
  const engineOf = new Map(
    view.edges
      .filter((e) => e.engine !== null)
      .map((e) => [`${e.from}|${e.to}|${e.relation}`, e.engine] as const),
  );
  const lines = base.lines.map(
    (l): KnowledgeLine => ({
      ...l,
      engine: engineOf.get(`${l.from}|${l.to}|${l.relation}`) ?? null,
    }),
  );
  const where = new Map<string, number>();
  base.columns.forEach((c, col) => {
    c.entities.forEach((x, row) => {
      where.set(x.key, col * 1_000 + row);
    });
  });
  const documents = visibleDocuments(view.documents, guesses);
  const docCol = MAP_COLUMNS.length;
  const docX = docCol * (colWidth + gap);
  const docLines: DocumentLine[] = [];
  documents.forEach((d, i) => {
    for (const link of d.links) {
      const at = where.get(link.key);
      if (at === undefined) continue;
      const col = Math.floor(at / 1_000);
      const row = at % 1_000;
      docLines.push({
        doc: d.id,
        key: link.key,
        basis: link.basis,
        dashed: link.basis === "search",
        x1: col * (colWidth + gap) + colWidth,
        y1: row * rowPitch + rowHeight / 2,
        x2: docX,
        y2: i * rowPitch + rowHeight / 2,
      });
    }
  });
  const rows = Math.max(
    base.columns.reduce((m, c) => Math.max(m, c.entities.length), 0),
    documents.length,
  );
  return {
    columns: base.columns,
    lines,
    documents,
    docLines,
    docX,
    docHeight: rowHeight,
    width: docX + colWidth,
    height: Math.max(0, rows * rowPitch - (rowPitch - rowHeight)),
  };
}
