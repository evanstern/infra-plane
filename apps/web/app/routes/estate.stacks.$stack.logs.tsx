import { runtimeLogLineSchema } from "@infra-plane/contracts";
import { type LogLine, LogStream } from "@infra-plane/ui/components/ds/log-stream";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router";
import { getWorkloadLogs, workloadLogsPath } from "~/lib/api";
import type { StackLayoutData } from "~/lib/stack-layout";
import { stackTabView } from "~/lib/views";

export const handle = { view: stackTabView("logs") };

// The stack's Logs tab (spec 044, US2): one workload at a time, the last 200 lines, a search over
// at most the last 5,000, and Follow, which appends lines from the server's event stream until
// Stop or until the operator leaves the page.
export function meta() {
  return [{ title: "Stack logs - infra-plane" }];
}

const TAIL = 200;
const SEARCH_WINDOW = 5000;
/** Lines kept in the page while following; older ones drop off the top. */
const KEEP = SEARCH_WINDOW;

const toLine = (l: { at: string | null; text: string }): LogLine => ({
  text: l.text,
  ...(l.at ? { at: l.at } : {}),
});

export default function StackLogs() {
  const { host, detail } = useOutletContext<StackLayoutData>();
  const [workloadId, setWorkloadId] = useState(detail.workloads[0]?.id ?? "");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<LogLine[]>([]);
  const [searched, setSearched] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [following, setFollowing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const sourceRef = useRef<EventSource | null>(null);

  const workload = detail.workloads.find((w) => w.id === workloadId);
  const canFollow = host.capabilities.logsFollow && host.reachable;

  function stopFollow() {
    sourceRef.current?.close();
    sourceRef.current = null;
    setFollowing(false);
  }

  // Leaving the page ends the stream.
  useEffect(() => () => sourceRef.current?.close(), []);

  // The page of lines: on a workload or a search change (which also ends a running follow).
  useEffect(() => {
    if (!workloadId) return;
    let cancelled = false;
    sourceRef.current?.close();
    sourceRef.current = null;
    setFollowing(false);
    setNote(null);
    setLoading(true);
    getWorkloadLogs(host.name, workloadId, { tail: TAIL, ...(query ? { q: query } : {}) }).then(
      (page) => {
        if (cancelled) return;
        setLines(page.lines.map(toLine));
        setSearched(query ? page.searchedLines : null);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        if (cancelled) return;
        setLines([]);
        setSearched(null);
        setError(e instanceof Error ? e.message : "Unexpected error");
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [host.name, workloadId, query]);

  function follow() {
    if (!workloadId) return;
    setNote(null);
    const source = new EventSource(`${workloadLogsPath(host.name, workloadId)}/stream`);
    sourceRef.current = source;
    setFollowing(true);
    source.addEventListener("line", ((event: MessageEvent<string>) => {
      try {
        const parsed = runtimeLogLineSchema.safeParse(JSON.parse(event.data));
        if (!parsed.success) return;
        const next = toLine(parsed.data);
        setLines((prev) => [...prev, next].slice(-KEEP));
      } catch {
        // A frame that is not JSON is skipped.
      }
    }) as EventListener);
    const ended = (event: Event) => {
      source.close();
      if (sourceRef.current === source) sourceRef.current = null;
      setFollowing(false);
      let reason = "";
      try {
        const code = (JSON.parse((event as MessageEvent<string>).data) as { code?: string }).code;
        if (code) reason = ` (${code})`;
      } catch {
        // A connection failure carries no data.
      }
      setNote(`The stream ended${reason}.`);
    };
    source.addEventListener("end", ended);
    source.addEventListener("error", ended);
  }

  if (detail.workloads.length === 0) {
    return <p className="text-sm text-muted-foreground">This stack has no workloads to read.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Workload</span>
          <select
            value={workloadId}
            onChange={(e) => setWorkloadId(e.target.value)}
            className="mono h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            {detail.workloads.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(draft.trim());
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
          {query ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft("");
                setQuery("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </form>
        {canFollow ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={following ? stopFollow : follow}
          >
            {following ? "Stop" : "Follow"}
          </Button>
        ) : null}
      </div>

      <p className="text-sm text-muted-foreground">
        Shows the last {TAIL} lines. A search covers at most the last{" "}
        {SEARCH_WINDOW.toLocaleString("en-US")} lines.
        {query && searched !== null
          ? ` Searched the last ${searched.toLocaleString("en-US")} lines for "${query}".`
          : ""}
      </p>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}

      <LogStream
        lines={lines}
        running={following}
        title={`Logs of ${workload?.name ?? workloadId}`}
        emptyText={loading ? "Loading..." : query ? "No lines match." : "No lines."}
        maxHeight={480}
      />
    </div>
  );
}
