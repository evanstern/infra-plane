import { type BackupStateView, backupStateSchema } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useEffect, useState } from "react";
import { BackupReportRow } from "~/components/backups/backup-report-row";
import { ReportFrame, ReportRows } from "~/components/reports/report-frame";
import { SignInCard } from "~/components/sign-in-card";
import { getBackups, getServices, isSignedOut, loadSignedIn } from "~/lib/api";
import { reportSentence } from "~/lib/report-shape";
import { backupSubjectKey } from "~/lib/services";
import { useUiIntentHandlers } from "~/lib/ui-intents";
import { backupsReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.backups";

export const handle = { view: backupsReportView, assist: "estate.report.backups" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Backups - infra-plane" }];
}

// Backup subject key -> the catalog service that answers to it. A failed or absent catalog is
// empty: rows then open the report's subject page rather than a service page that may not exist.
async function serviceNamesBySubject(): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  try {
    for (const entry of (await getServices()).entries) {
      const key = backupSubjectKey(entry);
      if (key && !(key in map)) map[key] = entry.name;
    }
  } catch {
    // No catalog to read: every service row falls back to the subject page.
  }
  return map;
}

// Like the inventory page: the load runs in the browser, and the event stream opens in an effect.
export async function clientLoader() {
  const loaded = await loadSignedIn(async () => {
    const [state, services] = await Promise.all([getBackups(), serviceNamesBySubject()]);
    return { state, services };
  });
  return loaded;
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
  return <BackupsView loaderData={loaderData.state} services={loaderData.services} />;
}

function BackupsView({
  loaderData,
  services,
}: {
  loaderData: BackupStateView;
  services: Record<string, string>;
}) {
  const state = useLiveBackups(loaderData);
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const now = nowMs || Date.now();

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
  // The server orders subjects by flags, most severe first; the page keeps that order.
  const needsYou = rows.filter((s) => s.flags.length > 0);
  // "Backed up with a restore proved": no flag, and a restore passed at some time.
  const inOrder = state.subjects.filter(
    (s) => s.flags.length === 0 && s.proof.newestPassed !== null,
  ).length;
  const needsAll = state.subjects.filter((s) => s.flags.length > 0).length;

  const list = (items: typeof rows, showWhy: boolean) => (
    <ReportRows>
      {items.map((row) => (
        <BackupReportRow
          key={row.subject.key}
          row={row}
          nowMs={now}
          readAt={state.readAt}
          showWhy={showWhy}
          serviceName={services[row.subject.key] ?? null}
        />
      ))}
    </ReportRows>
  );

  return (
    <ReportFrame
      title="Backups"
      sentence={reportSentence({
        inOrder,
        total: state.subjects.length,
        needs: needsAll,
        noun: "subject",
        state: "backed up with a restore proved",
      })}
      readAt={state.readAt}
      sources={state.sources.map((s) => ({
        name: s.name,
        reachable: s.reachable,
        lastReadAt: s.lastReadAt,
        detail: s.reachable ? undefined : (s.error ?? undefined),
      }))}
      nowMs={now}
      needsCount={needsYou.length}
      allCount={rows.length}
      needs={list(needsYou, true)}
      all={list(rows, false)}
      emptyAll={
        filter
          ? "No subject matches the filter."
          : "No backup subjects yet. VMs, declared services and any backups found at a source appear here."
      }
      sourcesTestId="backup-sources"
      aside={
        filter ? (
          <div
            data-slot="assist-line"
            className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
          >
            <span>
              Showing {rows.length} of {state.subjects.length}: {filter.field}{" "}
              <span className="text-foreground">{filter.value}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setFilter(null)}>
              Clear filter
            </Button>
          </div>
        ) : null
      }
    />
  );
}
