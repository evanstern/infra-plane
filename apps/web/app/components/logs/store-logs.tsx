// The Logs tab body when a log store exists (spec 061, US2): the store's lines for one entity,
// a search, a window, and Follow, which asks again every 5 seconds until Stop. Stacks and services
// keep the runtime's own view behind a "Live from the runtime" switch.
import { type LogWindow, logReportPath } from "@infra-plane/contracts";
import { LogStream } from "@infra-plane/ui/components/ds/log-stream";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, type LogQueryPage, queryLogs } from "~/lib/api";
import { toLogLines, UI_LINES, WINDOW_LABELS } from "~/lib/logs";

export const FOLLOW_MS = 5000;

const messageOf = (e: unknown): string =>
  e instanceof ApiError
    ? (e.detail ?? e.message)
    : e instanceof Error
      ? e.message
      : "Unexpected error";

export function StoreLogs({ entity, storeName }: { entity: string; storeName: string | null }) {
  const csrf = useCsrf();
  const [draft, setDraft] = useState("");
  const [term, setTerm] = useState("");
  const [windowId, setWindowId] = useState<LogWindow>("1h");
  const [page, setPage] = useState<LogQueryPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [following, setFollowing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const run = () =>
      queryLogs(
        {
          entities: [entity],
          ...(term ? { terms: [term] } : {}),
          window: windowId,
          limit: UI_LINES,
        },
        csrf,
      ).then(
        (p) => {
          if (cancelled) return;
          setPage(p);
          setError(null);
          setLoading(false);
        },
        (e: unknown) => {
          if (cancelled) return;
          // No stale lines are shown as current.
          setPage(null);
          setError(messageOf(e));
          setLoading(false);
        },
      );
    setLoading(true);
    void run();
    const timer = following ? setInterval(() => void run(), FOLLOW_MS) : null;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [entity, term, windowId, following, csrf]);

  const fullSize = logReportPath({
    entities: [entity],
    ...(term ? { terms: [term] } : {}),
    window: windowId,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setTerm(draft.trim());
          }}
        >
          <Input
            type="search"
            aria-label="Search logs"
            placeholder="Search lines"
            value={draft}
            maxLength={200}
            onChange={(e) => setDraft(e.target.value)}
            className="w-56"
          />
          <Button type="submit" size="sm" variant="outline">
            Search
          </Button>
          {term ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft("");
                setTerm("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </form>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Time window</span>
          <select
            value={windowId}
            onChange={(e) => setWindowId(e.target.value as LogWindow)}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            {(Object.keys(WINDOW_LABELS) as LogWindow[]).map((w) => (
              <option key={w} value={w}>
                {WINDOW_LABELS[w]}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={() => setFollowing((f) => !f)}
        >
          {following ? "Stop" : "Follow"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Read from {storeName ?? "the log store"}, newest at the bottom, at most {UI_LINES} lines.
        {page?.more ? " More lines exist; narrow the search." : ""}{" "}
        <Link className="underline" to={fullSize}>
          Open in the Logs report
        </Link>
      </p>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <LogStream
        lines={page ? toLogLines(page.lines) : []}
        running={following}
        title={`Logs of ${entity}`}
        emptyText={loading ? "Loading..." : error ? "No lines." : "No lines."}
        maxHeight={480}
        timeColumnPx={150}
      />
    </div>
  );
}

/** The tab for a stack or a service: the store's lines, or the runtime's own view when switched. */
export function StoreOrRuntimeLogs({
  entity,
  storeName,
  runtime,
}: {
  entity: string;
  storeName: string | null;
  /** The built runtime view; null when the entity has none (a service with no stack). */
  runtime: React.ReactNode | null;
}) {
  const [live, setLive] = useState(false);
  return (
    <div className="space-y-4">
      {runtime ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
          Live from the runtime
        </label>
      ) : null}
      {live && runtime ? runtime : <StoreLogs entity={entity} storeName={storeName} />}
    </div>
  );
}
