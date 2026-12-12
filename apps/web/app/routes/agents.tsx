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
import { Link } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { isRunFinal, runKindLabel, toolCallsText } from "~/lib/agents";
import {
  formatTime,
  isSignedOut,
  listAgentRuntimes,
  listRuns,
  loadSignedIn,
  type RunList,
  runPath,
  type SignedOut,
} from "~/lib/api";
import type { Route } from "./+types/agents";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Agents - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(async () => {
    const [page, runtimes] = await Promise.all([
      listRuns(),
      // Without the list the empty state simply does not say whether a runtime exists.
      listAgentRuntimes().then(
        (l) => l.runtimes.some((r) => r.revokedAt === null),
        () => true,
      ),
    ]);
    return { page, hasRuntime: runtimes };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Agents</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function AgentsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <AgentsView loaderData={loaderData} />;
}

const REFRESH_MS = 3000;

function AgentsView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const [page, setPage] = useState<RunList>(loaderData.page);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPage(loaderData.page);
  }, [loaderData]);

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
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Agents</h1>
        <Link
          to="/agent-keys"
          className="text-sm text-fg-accent underline-offset-2 hover:underline"
        >
          Agent keys
        </Link>
      </div>

      <h2 className="text-lg font-semibold">Runs</h2>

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
          {loaderData.hasRuntime ? (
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
