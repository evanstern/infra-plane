import { type BackupStateView, backupStateSchema } from "@infra-plane/contracts";
import { SourceCheckHead } from "@infra-plane/ui/components/ds/backup-badges";
import { BackupRow } from "@infra-plane/ui/components/ds/backup-row";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getBackups, isSignedOut, loadSignedIn, type SignedOut } from "~/lib/api";
import { useUiIntentHandlers } from "~/lib/ui-intents";
import { backupsReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.backups";

export const handle = { view: backupsReportView, assist: "estate.report.backups" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Backups - infra-plane" }];
}

// Like the inventory page: the load runs in the browser, and the event stream opens in an effect.
export async function clientLoader() {
  return loadSignedIn(() => getBackups());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Backups</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

function useLiveBackups(initial: BackupStateView): BackupStateView {
  const [state, setState] = useState(initial);
  useEffect(() => {
    const source = new EventSource("/api/backups/events");
    const onMessage = (event: MessageEvent<string>) => {
      // A message that is not JSON, or does not match the contract, keeps the last state.
      try {
        const parsed = backupStateSchema.safeParse(JSON.parse(event.data));
        if (parsed.success) setState(parsed.data);
      } catch {
        // Not JSON: ignore.
      }
    };
    source.addEventListener("snapshot", onMessage as EventListener);
    source.addEventListener("change", onMessage as EventListener);
    return () => source.close();
  }, []);
  return state;
}

export default function BackupsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <BackupsView loaderData={loaderData} />;
}

function BackupsView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const state = useLiveBackups(loaderData);
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const now = nowMs || Date.now();
  const unreachable = state.sources.filter((s) => !s.reachable);
  // The server orders subjects by flags, most severe first; the page keeps that order.
  const flagged = state.subjects.filter((s) => s.flags.length > 0).length;
  // Spec 109: the Schedule column shows when some source reports its jobs.
  const showSchedule = state.sources.some((s) => s.schedules === true);

  // What the assistant can do to this page (spec 042): filter the subjects. The page has its own
  // "Clear filter", so it can be reversed with the panel closed.
  const [filter, setFilter] = useState<{ field: string; value: string } | null>(null);
  useUiIntentHandlers({
    filter: ({ field, value }) => {
      if (!["flagged", "kind", "subject"].includes(field)) {
        return { refused: "the report filters by flagged, kind or subject." };
      }
      const before = filter;
      setFilter({ field, value: String(value) });
      return {
        text: `Filtered the Backups report to ${field} ${String(value)}.`,
        undo: () => setFilter(before),
      };
    },
  });
  const rows = filter
    ? state.subjects.filter((row) => {
        const v = filter.value.trim().toLowerCase();
        if (filter.field === "flagged")
          return v === "false" ? row.flags.length === 0 : row.flags.length > 0;
        if (filter.field === "kind") return row.subject.kind.toLowerCase() === v;
        return row.subject.name.toLowerCase().includes(v) || row.subject.key.toLowerCase() === v;
      })
    : state.subjects;

  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Backups</h1>

      <div data-testid="backup-sources" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Sources:</span>
        {state.sources.length === 0 ? <span>none configured</span> : null}
        {state.sources.map((source) => (
          <span key={source.name} className="inline-flex items-center gap-1">
            <span className="mono">{source.name}</span>
            <StatusBadge family="Node" state={source.reachable ? "online" : "offline"} />
          </span>
        ))}
        <span className="text-muted-foreground">
          {state.readAt ? `read ${formatAgo(state.readAt, now)}` : "not read yet"}
        </span>
      </div>

      {unreachable.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {unreachable.map((s) => (
            <p key={s.name}>
              Source {s.name} is unreachable. Its subjects show data last read{" "}
              {s.lastReadAt ? formatAgo(s.lastReadAt, now) : "never"}.
            </p>
          ))}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              Subjects{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {state.subjects.length} total, {flagged} flagged
              </span>
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {filter ? (
            <div
              data-slot="assist-line"
              className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
            >
              <span>
                Showing {rows.length} of {state.subjects.length}: {filter.field}{" "}
                <span className="text-foreground">{filter.value}</span>
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setFilter(null)}>
                Clear filter
              </Button>
            </div>
          ) : null}
          {state.subjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No backup subjects yet. VMs, declared services and any backups found at a source
              appear here.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Last backup</TableHead>
                  <SourceCheckHead />
                  <TableHead>Size</TableHead>
                  {showSchedule ? <TableHead>Schedule</TableHead> : null}
                  <TableHead>Flags</TableHead>
                  <TableHead>Restore proof</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <BackupRow
                    key={row.subject.key}
                    row={row}
                    nowMs={now}
                    readAt={state.readAt}
                    showSchedule={showSchedule}
                  />
                ))}
              </TableBody>
            </Table>
          )}
          {state.sources.length > 0 && !showSchedule ? (
            <p data-testid="schedules-unknown" className="mt-3 text-sm text-muted-foreground">
              Schedules are not known: no backup source reports its scheduled jobs.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
