import type { DriftSourceStatus, StackDrift } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import {
  ConfigDiff,
  ConfigPill,
  InfrastructureSection,
  LastChecked,
} from "~/components/drift/drift-check-sections";
import { FindingList } from "~/components/drift/drift-sections";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { type DriftReport, getDriftReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { hasOnHost, stackDriftAddress } from "~/lib/drift";
import { configOf, type LoadedCheck, loadLatestCheck } from "~/lib/drift-checks";
import { useNowMs } from "~/lib/use-now";
import { driftReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.drift";

export const handle = { view: driftReportView, assist: "estate.drift" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Drift - infra-plane" }];
}

/** The report, and (spec 073) the latest scheduled check in full with the schedule that ran it. */
export type DriftReportLoad = DriftReport & { loadedCheck?: LoadedCheck | null };

export async function clientLoader() {
  return loadSignedIn(async (): Promise<DriftReportLoad> => {
    const report = await getDriftReport();
    const loadedCheck = await loadLatestCheck(report.lastCheck?.id ?? null);
    return { ...report, loadedCheck };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Drift</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function DriftReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <DriftReportView report={loaderData} />;
}

const isDrift = (s: StackDrift) =>
  [s.declared, s.onHost, s.running].some((x) => x === "drifted" || x === "missing");

function SourcesLine({ sources, nowMs }: { sources: readonly DriftSourceStatus[]; nowMs: number }) {
  if (sources.length === 0) return null;
  return (
    <ul aria-label="Sources" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {sources.map((s) => (
        <li key={s.id} className="inline-flex flex-wrap items-center gap-1">
          <span className="mono">{s.id}</span> ({s.adapter}, {s.role}){" "}
          <StatusBadge family="Node" state={s.ok ? "online" : "offline"} />
          <span className="text-muted-foreground">
            {nowMs > 0 ? `read ${formatAgo(s.readAt, nowMs)}` : ""}
          </span>
          {s.error ? <span className="basis-full text-destructive">{s.error}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function DriftReportView({ report }: { report: DriftReportLoad }) {
  const nowMs = useNowMs() || Date.now();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const onHost = hasOnHost(report.stacks);
  // The Config column shows only when a check has listed stacks (spec 073).
  const check = report.loadedCheck?.check ?? null;
  const showConfig = check !== null && check.stacks.length > 0;
  const columns = (onHost ? 4 : 3) + (showConfig ? 1 : 0);
  const toggle = (key: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Drift</h1>
      <SourcesLine sources={report.sources} nowMs={nowMs} />
      <LastChecked lastCheck={report.lastCheck} loaded={report.loadedCheck ?? null} nowMs={nowMs} />
      {report.sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No desired-state source is configured. Add one to compare what is declared with what runs
          (see docs/desired-state.md).
        </p>
      ) : report.stacks.length === 0 ? (
        <p className="text-sm text-muted-foreground">No source or runtime reports a stack.</p>
      ) : (
        <>
          {report.stacks.some(isDrift) ? null : (
            <p className="text-sm text-muted-foreground">Nothing has drifted.</p>
          )}
          <Table aria-label="Stacks">
            <TableHeader>
              <TableRow>
                <TableHead>Stack</TableHead>
                <TableHead>Declared</TableHead>
                {onHost ? <TableHead>On host</TableHead> : null}
                <TableHead>Running</TableHead>
                {showConfig ? <TableHead>Config</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.stacks.map((s) => {
                const key = `${s.host}/${s.stack}`;
                const expanded = open.has(key);
                const config = configOf(check, key);
                const expandable =
                  s.findings.length > 0 ||
                  config?.state === "drifted" ||
                  config?.state === "failed";
                return (
                  <Fragment key={key}>
                    <TableRow>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {expandable ? (
                            <button
                              type="button"
                              aria-expanded={expanded}
                              aria-label={`${expanded ? "Hide" : "Show"} findings for ${s.stack}`}
                              className="w-4 text-muted-foreground"
                              onClick={() => toggle(key)}
                            >
                              {expanded ? "▾" : "▸"}
                            </button>
                          ) : (
                            <span className="w-4" />
                          )}
                          <Link
                            to={stackDriftAddress(s.host, s.stack)}
                            className="font-medium underline-offset-2 hover:underline"
                          >
                            {s.stack}
                          </Link>
                          <span className="mono text-muted-foreground">{s.host}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge family="Drift" state={s.declared} />
                      </TableCell>
                      {onHost ? (
                        <TableCell>
                          {s.onHost ? <StatusBadge family="Drift" state={s.onHost} /> : null}
                        </TableCell>
                      ) : null}
                      <TableCell>
                        {s.running ? <StatusBadge family="Drift" state={s.running} /> : null}
                      </TableCell>
                      {showConfig ? (
                        <TableCell>{config ? <ConfigPill config={config} /> : null}</TableCell>
                      ) : null}
                    </TableRow>
                    {expanded ? (
                      <TableRow>
                        <TableCell colSpan={columns}>
                          {s.findings.length > 0 ? (
                            <FindingList findings={s.findings} label={`Findings for ${s.stack}`} />
                          ) : null}
                          {config &&
                          config.state !== "in-sync" &&
                          config.state !== "not-checked" ? (
                            <ConfigDiff config={config} label={`Config check for ${s.stack}`} />
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </>
      )}
      <InfrastructureSection
        workspaces={report.workspaces}
        checked={report.lastCheck !== undefined}
      />
    </section>
  );
}
