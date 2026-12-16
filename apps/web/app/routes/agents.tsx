import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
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

/** The page's in-page sections, with the anchors the section nav and the command bar link to. */
const AGENT_SECTIONS = [
  { id: "runs", label: "Runs" },
  { id: "schedules", label: "Schedules" },
  { id: "reports", label: "Reports" },
] as const;

/**
 * Deep links (spec 100 D3): `#runs`, `#schedules` and `#reports` scroll to the section and move
 * focus to its heading, after the load and on every later hash change. `?new=schedule` lands on
 * the Schedules section, whose form it opens.
 */
function useSectionFocus() {
  const { hash, search, key } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` re-runs this for a repeated link.
  useEffect(() => {
    const fromHash = AGENT_SECTIONS.find((s) => `#${s.id}` === hash)?.id;
    const id =
      fromHash ?? (new URLSearchParams(search).get("new") === "schedule" ? "schedules" : null);
    if (!id) return;
    document.getElementById(id)?.scrollIntoView?.({ block: "start" });
    document.getElementById(`${id}-heading`)?.focus({ preventScroll: true });
  }, [hash, search, key]);
}

export default function AgentsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <AgentsView loaderData={loaderData} />;
}

function AgentsView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  useSectionFocus();
  return (
    <section className="space-y-8">
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold">Automation</h1>
          <Link
            to="/agent-keys"
            className="text-sm text-fg-accent underline-offset-2 hover:underline"
          >
            Agent keys
          </Link>
        </div>
        <p data-slot="agents-subtitle" className="text-sm text-fg-muted">
          Runs, schedules, runbooks and reports
        </p>
        <nav aria-label="Automation sections" data-slot="agents-section-nav" className="flex gap-4">
          {AGENT_SECTIONS.map((s) => (
            <Link
              key={s.id}
              to={{ hash: `#${s.id}` }}
              className="text-sm font-medium text-fg-accent underline-offset-2 hover:underline"
            >
              {s.label}
            </Link>
          ))}
        </nav>
      </div>
      <div id="runs" className="scroll-mt-4">
        {loaderData.runs ? (
          <RunsSection initial={loaderData.runs} />
        ) : (
          <section aria-labelledby="runs-heading" className="space-y-2">
            <h2 id="runs-heading" tabIndex={-1} className="text-lg font-semibold">
              Runs
            </h2>
            <p data-slot="runs-unavailable" className="text-sm text-fg-muted">
              Runs could not be loaded. Reload the page to try again.
            </p>
          </section>
        )}
      </div>
      <div id="schedules" className="scroll-mt-4">
        {loaderData.schedules ? (
          <SchedulesSection initial={loaderData.schedules} />
        ) : (
          <section aria-labelledby="schedules-heading" className="space-y-2">
            <h2 id="schedules-heading" tabIndex={-1} className="text-lg font-semibold">
              Schedules
            </h2>
            <p data-slot="schedules-unavailable" className="text-sm text-fg-muted">
              Schedules could not be loaded. Reload the page to try again.
            </p>
          </section>
        )}
      </div>
      {loaderData.runbooks ? (
        <RunbooksSection initial={loaderData.runbooks} />
      ) : (
        <section aria-labelledby="runbooks-heading" className="space-y-2">
          <h2 id="runbooks-heading" tabIndex={-1} className="text-lg font-semibold">
            Runbooks
          </h2>
          <p data-slot="runbooks-unavailable" className="text-sm text-fg-muted">
            Runbooks could not be loaded. Reload the page to try again.
          </p>
        </section>
      )}
      <div id="reports" className="scroll-mt-4">
        {loaderData.reports ? (
          <ReportsSection initial={loaderData.reports} />
        ) : (
          <section aria-labelledby="reports-heading" className="space-y-2">
            <h2 id="reports-heading" tabIndex={-1} className="text-lg font-semibold">
              Reports
            </h2>
            <p data-slot="reports-unavailable" className="text-sm text-fg-muted">
              Reports could not be loaded. Reload the page to try again.
            </p>
          </section>
        )}
      </div>
    </section>
  );
}

const REFRESH_MS = 3000;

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
      <h2 id="runs-heading" tabIndex={-1} className="text-lg font-semibold">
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
        <Table aria-label="Runs">
          <TableHeader>
            <TableRow>
              <TableHead>Run</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Agent</TableHead>
              <TableHead>Asked</TableHead>
              <TableHead>Tool calls</TableHead>
              <TableHead>Started</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.runs.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <StatusBadge family="Run" state={r.state} />
                </TableCell>
                <TableCell data-slot="run-kind">{runKindLabel(r.kind)}</TableCell>
                <TableCell>
                  <ActorTag kind="agent" name={r.runtimeName} />
                </TableCell>
                <TableCell className="max-w-[28rem] whitespace-normal">
                  <Link
                    to={runPath(r.id)}
                    className="line-clamp-2 text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                  >
                    {r.task}
                  </Link>
                </TableCell>
                <TableCell className="tabular-nums">{toolCallsText(r.toolCalls)}</TableCell>
                <TableCell className="whitespace-nowrap text-fg-muted">
                  {formatTime(r.createdAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {page.nextCursor ? (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void more()}>
          Load more
        </Button>
      ) : null}
    </section>
  );
}
