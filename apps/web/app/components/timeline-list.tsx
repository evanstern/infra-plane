import {
  entityKeySchema,
  TIMELINE_KINDS,
  type TimelineKind,
  type TimelinePage,
} from "@infra-plane/contracts";
import {
  groupTimelineEvents,
  TimelineIncidentGroup,
  TimelineRow,
  timelineKindLabel,
} from "@infra-plane/ui/components/ds/timeline-row";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { formatTimeFixed, useTimeFormat } from "@infra-plane/ui/lib/format";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { listTimeline } from "~/lib/api";
import {
  filtersFromParams,
  filtersToParams,
  hasFilters,
  requestFromFilters,
  type TimelineFilters,
  WINDOWS,
  type WindowId,
} from "~/lib/timeline-filters";
import { useUiIntentHandlers } from "~/lib/ui-intents";

/** How long the search field waits after the last key before it searches (spec 099 D6). */
export const SEARCH_DEBOUNCE_MS = 400;

/**
 * The change timeline: filters in the address, rows newest first, "Load older" at the end.
 * `initial` is the first page for the current address (the route loads it, so Back works);
 * `error` is the message of a refused request. With `entity` set the list is fixed to that
 * entity and the entity filter is not shown (the Changes tab).
 */
export function TimelineList({
  initial,
  error = null,
  entity,
}: {
  initial: TimelinePage | null;
  error?: string | null;
  entity?: string;
}) {
  const [params, setParams] = useSearchParams();
  const filters = filtersFromParams(params);
  const [entityText, setEntityText] = useState(filters.entity);
  const [actorText, setActorText] = useState(filters.actor);
  const [qText, setQText] = useState(filters.q);
  const timeFormat = useTimeFormat();
  const [events, setEvents] = useState(initial?.events ?? []);
  const [cursor, setCursor] = useState(initial?.nextCursor ?? null);
  const [unreachable, setUnreachable] = useState(initial?.unreachable ?? []);
  const [searchedTo, setSearchedTo] = useState(initial?.searchedTo ?? null);
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  useEffect(() => {
    setEvents(initial?.events ?? []);
    setCursor(initial?.nextCursor ?? null);
    setUnreachable(initial?.unreachable ?? []);
    setSearchedTo(initial?.searchedTo ?? null);
    setMoreError(null);
  }, [initial]);
  useEffect(() => {
    setEntityText(filters.entity);
    setActorText(filters.actor);
    setQText(filters.q);
  }, [filters.entity, filters.actor, filters.q]);

  // The filters last asked for. The address updates only after the page's data loads, so a second
  // change made before then must build on the first, not on the address it has yet to replace.
  const asked = useRef({ address: params.toString(), filters });
  if (asked.current.address !== params.toString()) {
    asked.current = { address: params.toString(), filters };
  }
  const apply = (next: TimelineFilters) => {
    asked.current = { ...asked.current, filters: next };
    setParams(filtersToParams(next));
  };
  const set = (patch: Partial<TimelineFilters>) => apply({ ...asked.current.filters, ...patch });
  // The search runs a moment after the last key; Enter or Apply runs it at once.
  const setRef = useRef(set);
  setRef.current = set;
  useEffect(() => {
    if (qText.trim() === filters.q) return;
    const t = setTimeout(() => setRef.current({ q: qText.trim() }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [qText, filters.q]);
  const toggleKind = (k: TimelineKind) =>
    set({
      kinds: filters.kinds.includes(k)
        ? filters.kinds.filter((x) => x !== k)
        : [...filters.kinds, k],
    });

  // What the assistant can do to this page (spec 042): filter it and pick rows. The Changes tab
  // lists one fixed entity under the VM's profile, which declares neither, so it registers nothing.
  const [selected, setSelected] = useState<string[]>([]);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  useUiIntentHandlers(
    {
      filter: ({ field, value }) => {
        const before = filtersRef.current;
        const text = String(value).trim();
        let next: TimelineFilters;
        if (field === "entity") {
          if (!entityKeySchema.safeParse(text).success) {
            return { refused: `"${text}" is not an entity such as vm:101.` };
          }
          next = { ...before, entity: text };
        } else if (field === "actor") {
          next = { ...before, actor: text };
        } else if (field === "q") {
          next = { ...before, q: text };
        } else if (field === "kind") {
          if (!(TIMELINE_KINDS as readonly string[]).includes(text)) {
            return { refused: `"${text}" is not a kind of change.` };
          }
          next = { ...before, kinds: [text as TimelineKind] };
        } else if (field === "window") {
          const w = WINDOWS.find((x) => x.id === text);
          if (!w) return { refused: `"${text}" is not a time window.` };
          next = { ...before, from: "", to: "", window: w.id };
        } else {
          return {
            refused: "the Timeline filters by entity, actor, kind, window or search text (q).",
          };
        }
        apply(next);
        return {
          text: `Filtered the Timeline to ${field} ${text}.`,
          undo: () => apply(before),
        };
      },
      select: ({ ids }) => {
        const found = events.filter((e) => ids.includes(e.id)).map((e) => e.id);
        if (found.length === 0) return { refused: "none of those changes is on the page." };
        const before = selected;
        setSelected(found);
        return {
          text: `Selected ${found.length} ${found.length === 1 ? "change" : "changes"}.`,
          undo: () => setSelected(before),
        };
      },
    },
    !entity,
  );

  async function loadOlder() {
    if (!cursor) return;
    setBusy(true);
    setMoreError(null);
    try {
      const next = await listTimeline({
        ...requestFromFilters(filters, Date.now(), entity),
        cursor,
      });
      setEvents((prev) => [...prev, ...next.events]);
      setCursor(next.nextCursor);
      setUnreachable((prev) => [...new Set([...prev, ...next.unreachable])]);
      setSearchedTo(next.searchedTo ?? null);
    } catch (e) {
      setMoreError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  const widerWindow = WINDOWS.find((w) => w.id === "all" && filters.window !== "all");
  const fromTo = filters.from || filters.to;

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          set({ entity: entityText.trim(), actor: actorText.trim(), q: qText.trim() });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="tl-window">Time window</Label>
          <select
            id="tl-window"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={fromTo ? "" : filters.window}
            onChange={(e) =>
              apply({ ...filters, from: "", to: "", window: e.target.value as WindowId })
            }
          >
            {fromTo ? <option value="">Custom range</option> : null}
            {WINDOWS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </div>
        {entity ? null : (
          <div className="space-y-1.5">
            <Label htmlFor="tl-entity">Entity</Label>
            <Input
              id="tl-entity"
              className="mono w-44"
              placeholder="vm:101"
              value={entityText}
              onChange={(e) => setEntityText(e.target.value)}
            />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="tl-q">Search</Label>
          <Input
            id="tl-q"
            type="search"
            className="w-56"
            placeholder="Name, entity or parameter"
            value={qText}
            onChange={(e) => setQText(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tl-actor">Actor</Label>
          <Input
            id="tl-actor"
            className="w-40"
            value={actorText}
            onChange={(e) => setActorText(e.target.value)}
          />
        </div>
        <Button type="submit">Apply</Button>
        {hasFilters(filters) ? (
          <Button type="button" variant="outline" onClick={() => setParams(new URLSearchParams())}>
            Clear
          </Button>
        ) : null}
        <fieldset className="basis-full">
          <legend className="mb-1.5 text-sm font-medium">Kind</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {TIMELINE_KINDS.map((k) => (
              <label key={k} className="inline-flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={filters.kinds.includes(k)}
                  onChange={() => toggleKind(k)}
                />
                {timelineKindLabel(k)}
              </label>
            ))}
          </div>
        </fieldset>
      </form>

      {error ? (
        <p role="alert" className="text-sm text-fg-danger">
          {error}
        </p>
      ) : null}
      {unreachable.length > 0 ? (
        <p role="alert" className="text-sm text-fg-muted">
          Some changes may be missing: could not read {unreachable.join(", ")}.
        </p>
      ) : null}

      {initial === null ? null : events.length === 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">
            {filters.q
              ? `No changes match "${filters.q}" in this window.`
              : "No changes in this window."}
          </p>
          {widerWindow ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => apply({ ...filters, from: "", to: "", window: "all" })}
            >
              Show all time
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {selected.length > 0 ? (
            <div
              data-slot="assist-line"
              className="flex flex-wrap items-center gap-2 text-sm text-fg-muted"
            >
              <span>
                {selected.length} {selected.length === 1 ? "change" : "changes"} selected
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setSelected([])}>
                Clear selection
              </Button>
            </div>
          ) : null}
          <ol className="m-0 list-none border-t border-border p-0">
            {groupTimelineEvents(events).map((entry) =>
              entry.kind === "incident" ? (
                <TimelineIncidentGroup
                  key={`incident:${entry.incident.id}`}
                  incident={entry.incident}
                  events={entry.events}
                  selectedIds={selected}
                  showEntity={!entity}
                />
              ) : (
                <TimelineRow
                  key={entry.event.id}
                  event={entry.event}
                  showEntity={!entity}
                  selected={selected.includes(entry.event.id)}
                />
              ),
            )}
          </ol>
        </>
      )}

      {moreError ? (
        <p role="alert" className="text-sm text-fg-danger">
          {moreError}
        </p>
      ) : null}
      {cursor && filters.q && searchedTo ? (
        <p data-slot="searched-back" className="text-sm text-fg-muted">
          Searched back to {formatTimeFixed(searchedTo, timeFormat)}.
        </p>
      ) : null}
      {cursor ? (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void loadOlder()}>
          {filters.q ? "Search further" : "Load older"}
        </Button>
      ) : null}
    </div>
  );
}
