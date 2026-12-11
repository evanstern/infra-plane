import { TIMELINE_KINDS, type TimelineKind, type TimelinePage } from "@infra-plane/contracts";
import { TimelineRow, timelineKindLabel } from "@infra-plane/ui/components/ds/timeline-row";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useEffect, useState } from "react";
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
  const [events, setEvents] = useState(initial?.events ?? []);
  const [cursor, setCursor] = useState(initial?.nextCursor ?? null);
  const [unreachable, setUnreachable] = useState(initial?.unreachable ?? []);
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  useEffect(() => {
    setEvents(initial?.events ?? []);
    setCursor(initial?.nextCursor ?? null);
    setUnreachable(initial?.unreachable ?? []);
    setMoreError(null);
  }, [initial]);
  useEffect(() => {
    setEntityText(filters.entity);
    setActorText(filters.actor);
  }, [filters.entity, filters.actor]);

  const apply = (next: TimelineFilters) => setParams(filtersToParams(next));
  const set = (patch: Partial<TimelineFilters>) => apply({ ...filters, ...patch });
  const toggleKind = (k: TimelineKind) =>
    set({
      kinds: filters.kinds.includes(k)
        ? filters.kinds.filter((x) => x !== k)
        : [...filters.kinds, k],
    });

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
          set({ entity: entityText.trim(), actor: actorText.trim() });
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
          <p className="text-sm text-fg-muted">No changes in this window.</p>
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
        <ol className="m-0 list-none border-t border-border p-0">
          {events.map((event) => (
            <TimelineRow key={event.id} event={event} showEntity={!entity} />
          ))}
        </ol>
      )}

      {moreError ? (
        <p role="alert" className="text-sm text-fg-danger">
          {moreError}
        </p>
      ) : null}
      {cursor ? (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void loadOlder()}>
          Load older
        </Button>
      ) : null}
    </div>
  );
}
