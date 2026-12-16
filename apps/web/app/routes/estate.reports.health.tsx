import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { HostsSection } from "~/components/health/health-sections";
import { ReportFrame, ReportRows } from "~/components/reports/report-frame";
import { ReportRow } from "~/components/reports/report-row";
import { SignInCard } from "~/components/sign-in-card";
import { getHealthReport, type HealthReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { checkPill, entityLabel } from "~/lib/health";
import { checkRowHref, checkWords, healthNeeds, healthSentence } from "~/lib/health-words";
import { latestRead } from "~/lib/report-shape";
import { useNowMs } from "~/lib/use-now";
import { healthReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.health";

export const handle = { view: healthReportView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Health - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getHealthReport());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Health</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function HealthReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <HealthReportView report={loaderData} />;
}

function HealthReportView({ report }: { report: HealthReport }) {
  const nowMs = useNowMs() || Date.now();
  const needs = healthNeeds(report, nowMs);
  const monitored = report.sources.length > 0 || report.checks.length > 0;
  return (
    <ReportFrame
      title="Health"
      sentence={monitored ? healthSentence(report, needs.length) : "Nothing is monitored."}
      readAt={latestRead(report.sources.map((s) => s.readAt))}
      sources={report.sources.map((s) => ({
        name: s.name,
        reachable: s.reachable,
        lastReadAt: s.readAt,
        detail: s.reachable ? undefined : (s.error ?? undefined),
      }))}
      nowMs={nowMs}
      needsCount={needs.length}
      allCount={report.checks.length}
      sourcesTestId="health-sources"
      needs={
        <ReportRows>
          {needs.map((n) => (
            <ReportRow
              key={n.key}
              id={n.key}
              subject={n.key}
              href={n.href}
              name={n.name}
              note={n.entity}
              why={n.why}
              flagged
            />
          ))}
        </ReportRows>
      }
      all={
        <div className="space-y-6">
          <ReportRows>
            {report.checks.map((c) => {
              const pill = checkPill(c.state);
              return (
                <ReportRow
                  key={c.id}
                  id={c.id}
                  subject={c.id}
                  href={checkRowHref(c.entity)}
                  name={c.name}
                  note={entityLabel(c.entity)}
                  flagged={c.state !== "up"}
                  trailing={
                    <span className="inline-flex items-center gap-2">
                      <StatusBadge family={pill.family} state={pill.state} />
                      {checkWords(c, nowMs)}
                    </span>
                  }
                />
              );
            })}
          </ReportRows>
          <HostsSection metrics={report.metrics} />
        </div>
      }
      emptyAll={
        monitored
          ? "No checks yet."
          : "Nothing is monitored. Add a health source or a runtime host (see docs/deploy.md)."
      }
    />
  );
}
