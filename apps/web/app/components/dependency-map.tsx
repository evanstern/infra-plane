import type { DependenciesResponse, DependencyGraphView } from "@infra-plane/contracts";
import { BlastRadiusList } from "@infra-plane/ui/components/ds/blast-radius-list";
import { cn } from "@infra-plane/ui/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { DependenciesTab } from "~/components/dependencies-tab";
import { type BlastRadiusView, getBlastRadius } from "~/lib/api";
import { layoutMap, MAP_GEOMETRY } from "~/lib/dependency-map";

const { colWidth, gap, rowHeight, rowPitch } = MAP_GEOMETRY;

/** The graph's own answer for one entity, so the narrow list needs no second read. */
function dependenciesOf(graph: DependencyGraphView, key: string): DependenciesResponse {
  return {
    entity: key as DependenciesResponse["entity"],
    needs: graph.edges.filter((e) => e.from === key),
    neededBy: graph.edges.filter((e) => e.to === key),
    missing: graph.missing,
  };
}

const linePath = (l: ReturnType<typeof layoutMap>["lines"][number]): string => {
  if (l.sameColumn) {
    const bow = 28;
    return `M ${l.x1} ${l.y1} C ${l.x1 + bow} ${l.y1}, ${l.x2 + bow} ${l.y2}, ${l.x2} ${l.y2}`;
  }
  const mid = (l.x1 + l.x2) / 2;
  return `M ${l.x1} ${l.y1} C ${mid} ${l.y1}, ${mid} ${l.y2}, ${l.x2} ${l.y2}`;
};

/**
 * `/estate/map` (SPEC 5, US4): five columns, a solid line for what runs on what, a dashed one for
 * shared volumes and networks and declared links. Selecting an entity reads its blast radius for
 * "it goes away" and highlights it; the rest is dimmed. Below 700 px the map gives way to the
 * selected entity's Dependencies list. The selection rides `?entity=` so the assistant sees it.
 */
export function DependencyMap({ graph }: { graph: DependencyGraphView }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("entity");
  const layout = useMemo(() => layoutMap(graph), [graph]);
  const [radius, setRadius] = useState<{ key: string; view: BlastRadiusView } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    setFailed(null);
    getBlastRadius(selected).then(
      (view) => {
        if (live) setRadius({ key: selected, view });
      },
      (e: unknown) => {
        if (live) setFailed(e instanceof Error ? e.message : "The blast radius could not be read.");
      },
    );
    return () => {
      live = false;
    };
  }, [selected]);

  const current = selected && radius?.key === selected ? radius.view : null;
  const affected = new Set(current?.entries.map((e) => e.key) ?? []);
  const stateOf = (key: string): "selected" | "affected" | "dimmed" | "idle" => {
    if (key === selected) return "selected";
    if (!current) return "idle";
    return affected.has(key) ? "affected" : "dimmed";
  };
  const lit = (key: string) => key === selected || affected.has(key);
  const select = (key: string) => {
    const next = new URLSearchParams(params);
    if (key === selected) next.delete("entity");
    else next.set("entity", key);
    setParams(next, { replace: true });
  };
  const known = graph.entities.filter((e) => e.kind === "service").map((e) => e.key.slice(8));

  if (layout.columns.every((c) => c.entities.length === 0)) {
    return (
      <div className="space-y-2">
        {graph.missing.map((m) => (
          <p key={m.source} className="text-sm text-muted-foreground">
            {m.reason}
          </p>
        ))}
        <p className="text-sm text-muted-foreground">
          No dependencies are known yet. See docs/dependencies.md to switch a source on.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {graph.missing.map((m) => (
        <p key={m.source} className="text-sm text-muted-foreground">
          {m.reason}
        </p>
      ))}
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
                  strokeWidth={lit(l.from) && lit(l.to) && current ? 2 : 1}
                  strokeDasharray={l.dashed ? "5 4" : undefined}
                  data-relation={l.relation}
                  className={cn(
                    lit(l.from) && lit(l.to) && current ? "stroke-fg-accent" : "stroke-ic-neutral",
                    current && !(lit(l.from) && lit(l.to)) && "opacity-30",
                  )}
                />
              ))}
            </svg>
            <fieldset className="absolute inset-0 m-0 min-w-0 border-0 p-0">
              <legend className="sr-only">Dependency map</legend>
              {layout.columns.map((c, col) =>
                c.entities.map((x, row) => {
                  const state = stateOf(x.key);
                  return (
                    <button
                      key={x.key}
                      type="button"
                      data-key={x.key}
                      data-state={state}
                      aria-pressed={x.key === selected}
                      title={x.key}
                      onClick={() => select(x.key)}
                      style={{
                        left: col * (colWidth + gap),
                        top: row * rowPitch,
                        width: colWidth,
                        height: rowHeight,
                      }}
                      className={cn(
                        "absolute truncate rounded-md border bg-bg-panel px-2 text-left font-mono text-sm text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                        state === "selected" && "border-border-strong bg-bg-sunken font-semibold",
                        state === "affected" && "border-fg-accent",
                        state === "dimmed" && "border-border opacity-40",
                        (state === "idle" || state === "dimmed") && "border-border",
                      )}
                    >
                      {x.name}
                    </button>
                  );
                }),
              )}
            </fieldset>
          </div>
          <p className="text-xs text-fg-muted">
            Solid lines: runs on or placed on. Dashed lines: a shared volume or network, or a
            declared link.
          </p>
        </div>
      </div>

      <div data-testid="map-narrow" className="space-y-3 min-[700px]:hidden">
        <p className="text-sm text-muted-foreground">
          {selected ? `Dependencies of ${selected}` : "Select an entity to see its dependencies."}
        </p>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {layout.columns.flatMap((c) =>
            c.entities.map((x) => (
              <li key={x.key}>
                <button
                  type="button"
                  aria-pressed={x.key === selected}
                  onClick={() => select(x.key)}
                  className="rounded-md border border-border px-2 py-1 font-mono text-sm"
                >
                  {x.name}
                </button>
              </li>
            )),
          )}
        </ul>
        {selected ? (
          <DependenciesTab response={dependenciesOf(graph, selected)} knownServices={known} />
        ) : null}
      </div>

      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {failed}
        </p>
      ) : null}
      {selected && current ? (
        <div className="max-w-2xl space-y-1">
          <p className="text-sm text-fg-muted">
            If <span className="font-mono">{selected}</span> goes away:
          </p>
          <BlastRadiusList radius={current} />
        </div>
      ) : null}
    </div>
  );
}
