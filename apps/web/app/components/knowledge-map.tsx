import type {
  DependencyGraphView,
  KnowledgeDocument,
  KnowledgeGraphView,
} from "@infra-plane/contracts";
import { cn } from "@infra-plane/ui/lib/utils";
import { FileText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getKnowledgeGraph } from "~/lib/api";
import { MAP_GEOMETRY } from "~/lib/dependency-map";
import { entityHref } from "~/lib/health";
import { type KnowledgeLayout, layoutKnowledge } from "~/lib/knowledge-map";

const { colWidth, gap, rowHeight, rowPitch } = MAP_GEOMETRY;

const linePath = (l: { x1: number; y1: number; x2: number; y2: number }): string => {
  const mid = (l.x1 + l.x2) / 2;
  return `M ${l.x1} ${l.y1} C ${mid} ${l.y1}, ${mid} ${l.y2}, ${l.x2} ${l.y2}`;
};

/** Where a document with no address of its own opens: its first linked entity's Docs tab. */
const docsHrefOf = (doc: KnowledgeDocument): string | null => {
  const key = doc.links[0]?.key;
  const href = key ? entityHref(key) : null;
  if (!href) return null;
  return key?.startsWith("vm:") || key?.startsWith("service:") ? `${href}/docs` : href;
};

const BASIS_WORDS = {
  declared: "declared",
  catalog: "from the catalog",
  search: "a guess",
} as const;

/** A document node: opens the document's address, or the entity's Docs tab when it has none. */
function DocumentNode({
  doc,
  className,
  style,
}: {
  doc: KnowledgeDocument;
  className?: string;
  style?: React.CSSProperties;
}) {
  const guess = doc.links.every((l) => l.basis === "search");
  const strongest = doc.links.some((l) => l.basis === "declared")
    ? "declared"
    : doc.links.some((l) => l.basis === "catalog")
      ? "catalog"
      : "search";
  const title = `${doc.title} (${doc.source}, ${BASIS_WORDS[strongest]})`;
  const cls = cn(
    "flex items-center gap-1 truncate rounded-md border bg-bg-panel px-2 text-left text-sm text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
    guess ? "border-dashed border-border" : "border-border-strong",
    className,
  );
  const body = (
    <>
      <FileText aria-hidden className="size-4 shrink-0 text-[var(--ic-neutral)]" />
      <span className="truncate">{doc.title}</span>
    </>
  );
  const common = {
    "data-doc": doc.id,
    "data-basis": guess ? "search" : "linked",
    title,
    style,
    className: cls,
  };
  if (doc.url) {
    return (
      <a {...common} href={doc.url} target="_blank" rel="noreferrer">
        {body}
      </a>
    );
  }
  const to = docsHrefOf(doc);
  return to ? (
    <Link {...common} to={to}>
      {body}
    </Link>
  ) : (
    <span {...common}>{body}</span>
  );
}

function KnowledgeLegend() {
  return (
    <p className="text-xs text-fg-muted">
      Solid lines: runs on or placed on, and a document the entity declares or the catalog lists.
      Dashed lines: a shared volume or network, an engine link, or a document that only matched a
      search (a guess).
    </p>
  );
}

/**
 * The Documents mode of `/estate/map` (spec 132, ADR-0125): one entity in focus, its neighbours up
 * to two steps away, and the documents linked to them. Clicking an entity refocuses on it. The
 * focus, depth and "Show guesses" ride the address (`?focus=`, `?depth=`, `?guesses=off`), so the
 * assistant sees them. Below 700 px the drawing gives way to lists.
 */
export function KnowledgeMap({ graph }: { graph: DependencyGraphView }) {
  const [params, setParams] = useSearchParams();
  const focus = params.get("focus") ?? "";
  const depth: 1 | 2 = params.get("depth") === "1" ? 1 : 2;
  const guesses = params.get("guesses") !== "off";
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "failed"; message: string }
    | { kind: "ready"; focus: string; depth: number; view: KnowledgeGraphView }
  >({ kind: "loading" });

  useEffect(() => {
    if (!focus) return;
    let live = true;
    setState({ kind: "loading" });
    // Guesses are always read; the toggle hides them without another round trip.
    getKnowledgeGraph({ focus, depth, hints: true }).then(
      (view) => {
        if (live) setState({ kind: "ready", focus, depth, view });
      },
      (e: unknown) => {
        if (live) {
          setState({
            kind: "failed",
            message: e instanceof Error ? e.message : "The knowledge graph could not be read.",
          });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [focus, depth]);

  const set = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    change(next);
    setParams(next, { replace: true });
  };
  const refocus = (key: string) => set((n) => n.set("focus", key));

  const view =
    state.kind === "ready" && state.focus === focus && state.depth === depth ? state.view : null;
  const layout: KnowledgeLayout | null = useMemo(
    () => (view ? layoutKnowledge(view, guesses) : null),
    [view, guesses],
  );
  const options = [...graph.entities].sort((a, b) => a.key.localeCompare(b.key));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1 text-sm">
          <span className="block font-medium">Focus</span>
          <select
            value={focus}
            onChange={(e) => refocus(e.target.value)}
            className="mono h-9 rounded-md border border-border bg-bg-panel px-2 text-sm"
          >
            {focus && !options.some((o) => o.key === focus) ? (
              <option value={focus}>{focus}</option>
            ) : null}
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.key}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="m-0 flex items-center gap-3 border-0 p-0 text-sm">
          <legend className="sr-only">Depth</legend>
          {([1, 2] as const).map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input
                type="radio"
                name="knowledge-depth"
                checked={depth === d}
                onChange={() =>
                  set((n) => (d === 2 ? n.delete("depth") : n.set("depth", String(d))))
                }
              />
              {d === 1 ? "1 step" : "2 steps"}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={guesses}
            onChange={(e) =>
              set((n) => (e.target.checked ? n.delete("guesses") : n.set("guesses", "off")))
            }
          />
          Show guesses
        </label>
      </div>

      {state.kind === "failed" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      {!view && state.kind === "loading" ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : null}

      {view && layout ? (
        <>
          {view.missing.map((m) => (
            <p key={m.source} className="text-sm text-muted-foreground">
              {m.reason}
            </p>
          ))}
          {view.skipped.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              Not read in time or unavailable: {view.skipped.join(", ")}. Documents or links may be
              missing.
            </p>
          ) : null}
          {view.truncated.entities > 0 || view.truncated.documents > 0 ? (
            <p className="text-sm text-muted-foreground">
              Showing the first {view.entities.length} entities and {view.documents.length}{" "}
              documents; {view.truncated.entities} entities and {view.truncated.documents} documents
              are not shown.
            </p>
          ) : null}

          <div className="relative hidden overflow-x-auto min-[700px]:block">
            <div style={{ width: layout.width }} className="space-y-2">
              <div className="relative h-5">
                {layout.columns.map((c, i) => (
                  <span
                    key={c.kind}
                    style={{ left: i * (colWidth + gap), width: colWidth }}
                    className="absolute text-xs font-semibold text-fg-muted"
                  >
                    {c.label}
                  </span>
                ))}
                <span
                  style={{ left: layout.docX, width: colWidth }}
                  className="absolute text-xs font-semibold text-fg-muted"
                >
                  Documents
                </span>
              </div>
              <div style={{ width: layout.width, height: layout.height }} className="relative">
                <svg
                  aria-hidden="true"
                  width={layout.width}
                  height={layout.height}
                  className="absolute inset-0"
                >
                  {layout.lines.map((l) => (
                    <path
                      key={`${l.from}|${l.to}|${l.relation}|${l.via ?? ""}`}
                      d={linePath(l)}
                      fill="none"
                      strokeWidth={1}
                      strokeDasharray={l.dashed || l.engine ? "5 4" : undefined}
                      data-relation={l.relation}
                      data-engine={l.engine ?? undefined}
                      className="stroke-ic-neutral"
                    />
                  ))}
                  {layout.docLines.map((l) => (
                    <path
                      key={`${l.doc}|${l.key}`}
                      d={linePath(l)}
                      fill="none"
                      strokeWidth={1}
                      strokeDasharray={l.dashed ? "3 4" : undefined}
                      data-doc-line={l.doc}
                      data-basis={l.basis}
                      className="stroke-fg-accent"
                    />
                  ))}
                </svg>
                <fieldset className="absolute inset-0 m-0 min-w-0 border-0 p-0">
                  <legend className="sr-only">Knowledge graph</legend>
                  {layout.columns.map((c, col) =>
                    c.entities.map((x, row) => (
                      <button
                        key={x.key}
                        type="button"
                        data-key={x.key}
                        data-state={x.key === focus ? "selected" : "idle"}
                        aria-pressed={x.key === focus}
                        title={`${x.key} (open to focus)`}
                        onClick={() => refocus(x.key)}
                        style={{
                          left: col * (colWidth + gap),
                          top: row * rowPitch,
                          width: colWidth,
                          height: rowHeight,
                        }}
                        className={cn(
                          "absolute truncate rounded-md border border-border bg-bg-panel px-2 text-left font-mono text-sm text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                          x.key === focus && "border-border-strong bg-bg-sunken font-semibold",
                        )}
                      >
                        {x.name}
                      </button>
                    )),
                  )}
                  {layout.documents.map((d, i) => (
                    <DocumentNode
                      key={d.id}
                      doc={d}
                      className="absolute"
                      style={{
                        left: layout.docX,
                        top: i * rowPitch,
                        width: colWidth,
                        height: rowHeight,
                      }}
                    />
                  ))}
                </fieldset>
              </div>
              <KnowledgeLegend />
            </div>
          </div>

          <div data-testid="knowledge-narrow" className="space-y-3 min-[700px]:hidden">
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {layout.columns.flatMap((c) =>
                c.entities.map((x) => (
                  <li key={x.key}>
                    <button
                      type="button"
                      aria-pressed={x.key === focus}
                      onClick={() => refocus(x.key)}
                      className="rounded-md border border-border px-2 py-1 font-mono text-sm"
                    >
                      {x.name}
                    </button>
                  </li>
                )),
              )}
            </ul>
            <h2 className="text-sm font-semibold text-fg-muted">Documents</h2>
            {layout.documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No documents are linked to these entities.
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {layout.documents.map((d) => (
                  <li key={d.id}>
                    <DocumentNode doc={d} className="h-9" />
                    <span className="text-xs text-fg-muted">
                      {d.links.map((l) => `${l.key} (${BASIS_WORDS[l.basis]})`).join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {layout.documents.length === 0 ? (
            <p className="hidden text-sm text-muted-foreground min-[700px]:block">
              No documents are linked to these entities. See docs/knowledge-graph.md to link one.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
