import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { SectionTabs } from "@infra-plane/ui/components/ds/section-tabs";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ReportsSection } from "~/components/reports/reports-section";
import { RunbooksSection } from "~/components/runbooks/runbooks-section";
import { SchedulesSection } from "~/components/schedules/schedules-section";
import { SignInCard } from "~/components/sign-in-card";
import { isRunFinal, runKindLabel, toolCallsText } from "~/lib/agents";
import {
  ApiError,
  formatTime,
  getSchedules,
  isSignedOut,
  listAgentRuntimes,
  listReports,
  listRuns,
  loadSignedIn,
  type ReportList,
  type RunList,
  runPath,
  type ScheduleList,
  type SignedOut,
} from "~/lib/api";
import { getRunbooks, type RunbookListView } from "~/lib/runbooks";
import { scheduleDomId } from "~/lib/schedules";
import { agentsView } from "~/lib/views";
import type { Route } from "./+types/agents";

export const handle = { view: agentsView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Automation - infra-plane" }];
}

interface RunsData {
  page: RunList;
  hasRuntime: boolean;
}

async function loadRuns(): Promise<RunsData> {
  const [page, hasRuntime] = await Promise.all([
    listRuns(),
    // Without the list the empty state simply does not say whether a runtime exists.
    listAgentRuntimes().then(
      (l) => l.runtimes.some((r) => r.revokedAt === null),
      () => true,
    ),
  ]);
  return { page, hasRuntime };
}

/**
 * The sections load independently: one API failing leaves the other section showing (its own
 * notice replaces the failed one). A 401 from either is still a sign-out for the whole page.
 */
export async function clientLoader() {
  return loadSignedIn(async () => {
    const [runs, schedules, reports, runbooks] = await Promise.allSettled([
      loadRuns(),
      getSchedules(),
      listReports(),
      getRunbooks(),
    ]);
    for (const r of [runs, schedules, reports, runbooks]) {
      if (r.status === "rejected" && r.reason instanceof ApiError && r.reason.status === 401) {
        throw r.reason;
      }
    }
    return {
      runs: runs.status === "fulfilled" ? runs.value : null,
      schedules: schedules.status === "fulfilled" ? schedules.value : null,
      reports: reports.status === "fulfilled" ? reports.value : null,
      runbooks: runbooks.status === "fulfilled" ? runbooks.value : null,
    } satisfies {
      runs: RunsData | null;
      schedules: ScheduleList | null;
      reports: ReportList | null;
      runbooks: RunbookListView | null;
    };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Automation</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

/** The page's tabs, in order. `#<id>` and `?new=schedule` select one (spec 100 D3, spec 151). */
const AGENT_TABS = [
  { id: "runs", label: "Runs" },
  { id: "schedules", label: "Schedules" },
  { id: "runbooks", label: "Runbooks" },
  { id: "reports", label: "Reports" },
] as const;
type AgentTab = (typeof AGENT_TABS)[number]["id"];

/** The tab a location names: `#runs`..`#reports`, a schedule anchor, or `?new=schedule`. */
function tabFor(hash: string, search: string): AgentTab | null {
  const named = AGENT_TABS.find((t) => `#${t.id}` === hash)?.id;
  if (named) return named;
  if (hash === "#schedules-heading" || hash.startsWith("#schedule-")) return "schedules";
  if (new URLSearchParams(search).get("new") === "schedule") return "schedules";
  return null;
}

/**
 * Deep links: the tab a hash or `?new=schedule` names is selected after the load and on every
 * later hash change, and focus moves to its panel heading. The page opens on Runs. Choosing a tab
 * replaces the hash (the link can be shared) and keeps focus on the tab, so the arrow keys go on.
 */
function useAgentTab(): [AgentTab, (id: string) => void] {
  const { hash, search, key } = useLocation();
  const navigate = useNavigate();
  const [tab, setTab] = useState<AgentTab>(() => tabFor(hash, search) ?? "runs");
  // A deep link asks for focus; it is given once the tab's panel is shown, not before.
  const [focusAsk, setFocusAsk] = useState<{ id: AgentTab; anchor: string } | null>(null);
  const chosen = useRef<AgentTab | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` re-runs this for a repeated link.
  useEffect(() => {
    const id = tabFor(hash, search);
    if (!id) return;
    setTab(id);
    if (chosen.current === id) {
      chosen.current = null;
      return;
    }
    chosen.current = null;
    setFocusAsk({ id, anchor: hash.length > 1 ? decodeURIComponent(hash.slice(1)) : id });
  }, [hash, search, key]);
  useEffect(() => {
    if (!focusAsk) return;
    // A fragment navigation (a typed address, Back) scrolls to the target and clears focus after
    // the location changed; a frame later the heading keeps it.
    const t = window.setTimeout(() => {
      (
        document.getElementById(focusAsk.anchor) ?? document.getElementById(focusAsk.id)
      )?.scrollIntoView?.({ block: "start" });
      document.getElementById(`${focusAsk.id}-heading`)?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(t);
  }, [focusAsk]);
  const choose = useCallback(
    (id: string) => {
      const next = AGENT_TABS.find((t) => t.id === id)?.id;
      if (!next) return;
      chosen.current = next;
      setTab(next);
      void navigate({ hash: `#${next}` }, { replace: true });
    },
    [navigate],
  );
  return [tab, choose];
}

export default function AgentsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <AgentsView loaderData={loaderData} />;
}

/** What waits on the operator: runs held for input, and schedules whose last run failed. */
function needsYou(loaderData: { runs: RunsData | null; schedules: ScheduleList | null }) {
  return {
    runs: (loaderData.runs?.page.runs ?? []).filter((r) => r.state === "input-required"),
    schedules: (loaderData.schedules?.schedules ?? []).filter((s) => s.lastRun?.state === "failed"),
  };
}

function NeedsYou({ runs, schedules }: ReturnType<typeof needsYou>) {
  if (runs.length === 0 && schedules.length === 0) return null;
  return (
    <section
      aria-labelledby="needs-you-heading"
      data-slot="needs-you"
      className="space-y-2 rounded-md border bg-bg-sunken p-4"
    >
      <h2 id="needs-you-heading" className="text-sm font-semibold">
        Needs you
      </h2>
      <ul className="space-y-1 text-sm">
        {runs.map((r) => (
          <li key={r.id} className="flex items-center gap-2">
            <span className="shrink-0">
              <StatusBadge family="Run" state={r.state} />
            </span>
            <Link
              to={runPath(r.id)}
              className="line-clamp-1 min-w-0 text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {`${r.task} waits for you`}
            </Link>
          </li>
        ))}
        {schedules.map((s) => (
          <li key={s.id} className="flex items-center gap-2">
            <span className="shrink-0">
              <StatusBadge family="Run" state="failed" />
            </span>
            <Link
              to={{ pathname: "/agents", hash: `#${scheduleDomId(s.id)}` }}
              className="line-clamp-1 min-w-0 text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {`${s.title}: last run failed ${formatTime(s.lastRun?.finishedAt ?? s.lastRun?.scheduledFor ?? s.updatedAt)}`}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Unavailable({ id, title }: { id: string; title: string }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-2">
      <h2 id={`${id}-heading`} tabIndex={-1} className="text-lg font-semibold outline-none">
        {title}
      </h2>
      <p data-slot={`${id}-unavailable`} className="text-sm text-fg-muted">
        {title} could not be loaded. Reload the page to try again.
      </p>
    </section>
  );
}

function AgentsView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const [tab, setTab] = useAgentTab();
  const needs = needsYou(loaderData);
  const counts: Record<AgentTab, number> = {
    runs: needs.runs.length,
    schedules: needs.schedules.length,
    runbooks: 0,
    reports: 0,
  };
  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Automation</h1>
        <p data-slot="agents-subtitle" className="text-sm text-fg-muted">
          Runs, schedules, runbooks and reports
        </p>
      </div>
      <NeedsYou {...needs} />
      <SectionTabs
        label="Automation sections"
        tabs={AGENT_TABS.map((t) => ({ ...t, count: counts[t.id] }))}
        value={tab}
        onValueChange={setTab}
        panels={{
          runs: (
            <div id="runs" className="scroll-mt-4">
              {loaderData.runs ? (
                <RunsSection initial={loaderData.runs} />
              ) : (
                <Unavailable id="runs" title="Runs" />
              )}
            </div>
          ),
          schedules: (
            <div id="schedules" className="scroll-mt-4">
              {loaderData.schedules ? (
                <SchedulesSection initial={loaderData.schedules} />
              ) : (
                <Unavailable id="schedules" title="Schedules" />
              )}
            </div>
          ),
          runbooks: (
            <div id="runbooks" className="scroll-mt-4">
              {loaderData.runbooks ? (
                <RunbooksSection initial={loaderData.runbooks} />
              ) : (
                <Unavailable id="runbooks" title="Runbooks" />
              )}
            </div>
          ),
          reports: (
            <div id="reports" className="scroll-mt-4">
              {loaderData.reports ? (
                <ReportsSection initial={loaderData.reports} />
              ) : (
                <Unavailable id="reports" title="Reports" />
              )}
            </div>
          ),
        }}
      />
      <p data-slot="agents-foot" className="text-sm">
        <Link
          to="/agent-keys"
          className="text-fg-muted underline-offset-2 hover:text-fg-accent hover:underline"
        >
          Agent keys
        </Link>
      </p>
    </section>
  );
}

const REFRESH_MS = 3000;

/** The one fact of a run row, as the mock-up has it: its kind, then what it waits for or its tool calls. */
function runFact(r: RunList["runs"][number]): string {
  const kind = runKindLabel(r.kind);
  if (r.state === "input-required") {
    return `${kind} · ${r.waitingOnPlanId ? "waits for your approval" : "waits for input"}`;
  }
  return `${kind} · ${toolCallsText(r.toolCalls)}`;
}

function RunsSection({ initial }: { initial: RunsData }) {
  const [page, setPage] = useState<RunList>(initial.page);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPage(initial.page);
  }, [initial]);
  const live = page.runs.some((r) => !isRunFinal(r.state));
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      // Refreshes the first page only; "Load more" rows stay until the next full load.
      void listRuns().then(
        (fresh) =>
          setPage((prev) => {
            const ids = new Set(fresh.runs.map((r) => r.id));
            return {
              runs: [...fresh.runs, ...prev.runs.filter((r) => !ids.has(r.id))],
              nextCursor: prev.nextCursor,
            };
          }),
        () => undefined,
      );
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [live]);

  const more = useCallback(async () => {
    if (!page.nextCursor) return;
    setBusy(true);
    setError(null);
    try {
      const next = await listRuns(page.nextCursor);
      setPage((prev) => ({ runs: [...prev.runs, ...next.runs], nextCursor: next.nextCursor }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }, [page.nextCursor]);

  return (
    <section aria-labelledby="runs-heading" className="space-y-4">
      <h2 id="runs-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
        Runs
      </h2>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {page.runs.length === 0 ? (
        <div
          data-slot="runs-empty"
          className="max-w-xl space-y-2 rounded-md border bg-bg-sunken p-4 text-sm"
        >
          <p className="font-medium">No agent runs yet.</p>
          {initial.hasRuntime ? (
            <p className="text-fg-muted">
              Open a VM and choose "Check this VM". The agent reads what it needs and, if a change
              is needed, proposes a plan for you to approve.
            </p>
          ) : (
            <p className="text-fg-muted">
              No agent runtime is configured.{" "}
              <Link to="/settings" className="text-fg-accent underline-offset-2 hover:underline">
                Add one in Settings
              </Link>{" "}
              to start runs.
            </p>
          )}
        </div>
      ) : (
        <ul aria-label="Runs" className="divide-y rounded-md border">
          {page.runs.map((r) => (
            <li key={r.id}>
              <Link
                to={runPath(r.id)}
                data-slot="run-row"
                className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 px-3 py-2 hover:bg-bg-sunken md:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto]"
              >
                <StatusBadge family="Run" state={r.state} />
                <span className="truncate text-fg-accent">{r.task}</span>
                <span
                  data-slot="run-fact"
                  className="col-start-2 text-sm text-fg-muted md:col-start-auto"
                >
                  {runFact(r)}
                </span>
                <span className="col-start-2 md:col-start-auto">
                  <ActorTag kind="agent" name={r.runtimeName} />
                </span>
                <span className="col-start-2 whitespace-nowrap text-sm text-fg-muted md:col-start-auto">
                  {formatTime(r.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {page.nextCursor ? (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void more()}>
          Load more
        </Button>
      ) : null}
    </section>
  );
}
