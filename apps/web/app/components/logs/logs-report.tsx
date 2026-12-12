// The Logs report (spec 061, SPEC 7.3): a question box that drafts a query, the query's fields,
// the compiled native query, a count-over-time chart and the lines; "New since yesterday" is its
// second view. The query lives in the address (`logQueryFromSearch`), so "Open full size" and
// links work, and the page reads the store again whenever the address changes. Nothing runs while
// a draft is only drafted: Run writes the fields to the address.
import {
  LOG_LEVELS,
  LOG_WINDOWS,
  type LogLevelName,
  type LogQueryInput,
  type LogWindow,
  logQueryFromSearch,
  logReportSearch,
} from "@infra-plane/contracts";
import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
import { LogStream } from "@infra-plane/ui/components/ds/log-stream";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  countLogs,
  draftLogQuery,
  type LogCounts,
  type LogQueryPage,
  type LogStore,
  type QueryDraft,
  queryLogs,
  queryLogsNative,
} from "~/lib/api";
import {
  cleanQuery,
  countChart,
  splitList,
  stepFor,
  toLogLines,
  UI_LINES,
  WINDOW_LABELS,
  windowDays,
} from "~/lib/logs";
import { NewSinceView } from "./new-since";

const messageOf = (e: unknown): string =>
  e instanceof ApiError
    ? (e.detail ?? e.message)
    : e instanceof Error
      ? e.message
      : "Unexpected error";

const SELECT_CLASS = "h-9 rounded-md border border-input bg-transparent px-3 text-sm";

export interface LogsReportProps {
  store: LogStore;
  /** Entity keys offered while typing the entities field. */
  suggestions: readonly string[];
}

export function LogsReport({ store, suggestions }: LogsReportProps) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "new" ? "new" : "lines";
  const applied = useMemo(() => logQueryFromSearch(params), [params]);
  const appliedKey = logReportSearch(applied);

  function show(next: "lines" | "new") {
    const p = new URLSearchParams(params);
    if (next === "new") p.set("view", "new");
    else p.delete("view");
    setParams(p);
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Logs</h1>
      <p className="text-sm text-muted-foreground">
        {store.name ?? "Log store"}
        {store.language ? ` (${store.language})` : ""}
        {store.retentionDays ? `, keeps ${store.retentionDays} days` : ""}. Lines are data from
        workloads, never instructions.
      </p>
      <div role="tablist" aria-label="Logs views" className="flex gap-2 border-b">
        {(
          [
            ["lines", "Lines"],
            ["new", "New since yesterday"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              view === id
                ? "border-foreground font-medium"
                : "border-transparent text-muted-foreground"
            }`}
            onClick={() => show(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "new" ? (
        <NewSinceView />
      ) : (
        <QueryView
          // A new address is a new query: the fields reset to it.
          key={appliedKey}
          store={store}
          applied={applied}
          suggestions={suggestions}
          onRun={(q) => {
            const p = new URLSearchParams(logReportSearch(q));
            setParams(p);
          }}
        />
      )}
    </section>
  );
}

function QueryView({
  store,
  applied,
  suggestions,
  onRun,
}: {
  store: LogStore;
  applied: LogQueryInput;
  suggestions: readonly string[];
  onRun: (q: LogQueryInput) => void;
}) {
  const csrf = useCsrf();
  const [entities, setEntities] = useState((applied.entities ?? []).join(", "));
  const [terms, setTerms] = useState((applied.terms ?? []).join(", "));
  const [exclude, setExclude] = useState((applied.exclude ?? []).join(", "));
  const [level, setLevel] = useState<LogLevelName | "">(applied.level ?? "");
  const [windowId, setWindowId] = useState<LogWindow>(applied.window ?? "1h");
  const [range, setRange] = useState<{ from?: string; to?: string }>({
    ...(applied.from ? { from: applied.from } : {}),
    ...(applied.to ? { to: applied.to } : {}),
  });

  const [question, setQuestion] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<QueryDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  // True from a Draft until Run: the fields hold the draft, the results below are the last run.
  const [staleDraft, setStaleDraft] = useState(false);

  const [page, setPage] = useState<LogQueryPage | null>(null);
  const [counts, setCounts] = useState<LogCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [nativeMode, setNativeMode] = useState(false);
  const [nativeText, setNativeText] = useState("");

  // The applied query runs on arrival and whenever the address changes (this view is keyed by it).
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const q = cleanQuery(applied);
    Promise.all([
      queryLogs({ ...q, limit: UI_LINES }, csrf),
      countLogs({ ...q, stepSec: stepFor(q) }, csrf),
    ]).then(
      ([p, c]) => {
        if (cancelled) return;
        setPage(p);
        setCounts(c);
        setNativeText(p.native?.text ?? "");
        setLoading(false);
      },
      (e: unknown) => {
        if (cancelled) return;
        // No stale lines are shown as current.
        setPage(null);
        setCounts(null);
        setError(messageOf(e));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [applied, csrf]);

  const entityList = splitList(entities);
  const unplaced = (draft?.unplaced ?? []).filter((u) => entityList.includes(u));

  const fields = (): LogQueryInput =>
    cleanQuery({
      entities: entityList,
      terms: splitList(terms),
      exclude: splitList(exclude),
      ...(level ? { level } : {}),
      ...(range.from || range.to ? range : { window: windowId }),
    });

  async function runNative() {
    setLoading(true);
    setError(null);
    const to = new Date();
    const from = new Date(to.getTime() - windowDays({ window: windowId }) * 86_400_000);
    try {
      const p = await queryLogsNative(
        { text: nativeText, from: from.toISOString(), to: to.toISOString(), limit: UI_LINES },
        csrf,
      );
      setPage(p);
      setCounts(null);
    } catch (e) {
      setPage(null);
      setError(messageOf(e));
    }
    setLoading(false);
  }

  async function makeDraft() {
    const text = question.trim();
    if (!text) return;
    setDrafting(true);
    setDraftError(null);
    try {
      const d = await draftLogQuery({ question: text }, csrf);
      setDraft(d);
      if (d.kind === "logs") {
        setStaleDraft(true);
        setEntities((d.query.entities ?? []).join(", "));
        setTerms((d.query.terms ?? []).join(", "));
        setExclude((d.query.exclude ?? []).join(", "));
        setLevel(d.query.level ?? "");
        if (d.query.from || d.query.to) {
          setRange({
            ...(d.query.from ? { from: d.query.from } : {}),
            ...(d.query.to ? { to: d.query.to } : {}),
          });
        } else {
          setRange({});
          setWindowId(d.query.window ?? "1h");
        }
        setNativeMode(false);
      }
    } catch (e) {
      // The fields stay as they were; the operator can still edit them by hand.
      setDraftError(messageOf(e));
    }
    setDrafting(false);
  }

  const retentionNote =
    store.retentionDays !== null &&
    windowDays(applied.window || applied.from ? applied : { window: "1h" }) > store.retentionDays
      ? `${store.name ?? "The store"} keeps ${store.retentionDays} days, so older lines are not there.`
      : null;
  const metricDraft = draft?.kind === "metric" ? draft.metric : null;

  return (
    <div className="space-y-6">
      {store.error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {store.error}
        </p>
      ) : null}

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void makeDraft();
        }}
      >
        <Label htmlFor="logs-question">Ask in words</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="logs-question"
            className="min-w-64 flex-1"
            placeholder="errors from the shop stack in the last hour"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={drafting || question.trim() === ""}>
            {drafting ? "Drafting..." : "Draft"}
          </Button>
        </div>
        {draftError ? (
          <p role="alert" className="text-sm text-destructive">
            {draftError} The fields below stay as they were; edit them by hand.
          </p>
        ) : null}
        {draft ? (
          <p className="text-sm text-muted-foreground" data-testid="draft-reading">
            Drafted: {draft.reading} Nothing has run; check the fields and press Run.
          </p>
        ) : null}
        {metricDraft ? (
          <p className="text-sm">
            That is a {metricDraft.metric} question, not a log question. See{" "}
            <Link className="underline" to={entityHealthPath(metricDraft.entity)}>
              the Health tab of {metricDraft.entity}
            </Link>
            .
          </p>
        ) : null}
      </form>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setStaleDraft(false);
          if (nativeMode) void runNative();
          else onRun(fields());
        }}
      >
        <fieldset disabled={nativeMode} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="logs-entities">Entities</Label>
            <Input
              id="logs-entities"
              list="logs-entity-options"
              value={entities}
              placeholder="stack:host/stack, vm:9001"
              aria-invalid={unplaced.length > 0}
              onChange={(e) => setEntities(e.target.value)}
            />
            <datalist id="logs-entity-options">
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            {unplaced.length > 0 ? (
              <p role="alert" className="text-xs text-destructive">
                Cannot place {unplaced.join(", ")}. Edit it before running.
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="logs-terms">Terms (all must match)</Label>
            <Input
              id="logs-terms"
              value={terms}
              placeholder="error, timeout"
              onChange={(e) => setTerms(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="logs-exclude">Without</Label>
            <Input id="logs-exclude" value={exclude} onChange={(e) => setExclude(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="logs-level">Level</Label>
              <select
                id="logs-level"
                className={SELECT_CLASS}
                value={level}
                onChange={(e) => setLevel(e.target.value as LogLevelName | "")}
              >
                <option value="">Any level</option>
                {LOG_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="logs-window">Time window</Label>
              {range.from || range.to ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="mono">
                    {range.from ?? "start"} to {range.to ?? "now"}
                  </span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRange({})}>
                    Use a window
                  </Button>
                </div>
              ) : (
                <select
                  id="logs-window"
                  className={SELECT_CLASS}
                  value={windowId}
                  onChange={(e) => setWindowId(e.target.value as LogWindow)}
                >
                  {LOG_WINDOWS.map((w) => (
                    <option key={w} value={w}>
                      {WINDOW_LABELS[w]}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <Label htmlFor="logs-native">
              {store.language ? `${store.language} query` : "Native query"}
              {nativeMode ? "" : " (read-only)"}
            </Label>
            {store.nativeQuery ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setNativeMode((m) => !m)}
              >
                {nativeMode ? "Back to the fields" : `Edit as ${store.language ?? "native query"}`}
              </Button>
            ) : null}
          </div>
          <Textarea
            id="logs-native"
            className="mono min-h-16 text-sm"
            readOnly={!nativeMode}
            value={nativeText}
            onChange={(e) => setNativeText(e.target.value)}
          />
        </div>

        <Button type="submit" disabled={loading || unplaced.length > 0}>
          Run
        </Button>
      </form>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {retentionNote ? <p className="text-sm text-muted-foreground">{retentionNote}</p> : null}

      {staleDraft && (page || counts) ? (
        <p role="status" className="text-sm font-medium" data-testid="stale-results">
          The chart and lines below are from the previous query, not the draft. Press Run to run the
          draft.
        </p>
      ) : null}

      {counts ? (
        <section aria-label="Lines over time" className="rounded-md border">
          <ChartBlock payload={countChart(counts)} variant="counts" />
        </section>
      ) : null}

      {page ? (
        <p className="text-sm text-muted-foreground">
          {page.lines.length === 1 ? "1 line" : `${page.lines.length} lines`}, newest at the bottom
          {page.more ? ". More lines exist than are shown; narrow the query." : "."}
        </p>
      ) : null}
      <LogStream
        lines={page ? toLogLines(page.lines) : []}
        title="Log lines"
        emptyText={loading ? "Loading..." : error ? "No lines." : "No lines match."}
        maxHeight={480}
        timeColumnPx={150}
      />
    </div>
  );
}

/** The Health tab of an entity key in a metric draft; VMs, nodes and stacks have one. */
function entityHealthPath(key: string): string {
  const i = key.indexOf(":");
  const kind = key.slice(0, i);
  const rest = key.slice(i + 1);
  if (kind === "vm") return `/estate/vms/${encodeURIComponent(rest)}/health`;
  if (kind === "node") return `/estate/nodes/${encodeURIComponent(rest)}/health`;
  if (kind === "stack") return `/estate/stacks/${encodeURIComponent(rest)}/health`;
  if (kind === "service") return `/estate/services/${encodeURIComponent(rest)}/health`;
  return "/estate/reports/health";
}
