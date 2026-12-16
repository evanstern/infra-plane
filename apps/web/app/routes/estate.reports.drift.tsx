import type { StackDrift } from "@infra-plane/contracts";
import { Layers } from "lucide-react";
import { InfrastructureSection, LastChecked } from "~/components/drift/drift-check-sections";
import { ReportFrame, ReportRows } from "~/components/reports/report-frame";
import { ReportRow } from "~/components/reports/report-row";
import { SignInCard } from "~/components/sign-in-card";
import { type DriftReport, getDriftReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { stackDriftAddress } from "~/lib/drift";
import { configOf, type LoadedCheck, loadLatestCheck } from "~/lib/drift-checks";
import { driftNeeds, driftReportSentence, stackKey, stackWords } from "~/lib/drift-words";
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

function DriftReportView({ report }: { report: DriftReportLoad }) {
  const nowMs = useNowMs() || Date.now();
  const check = report.loadedCheck?.check ?? null;
  const needs = driftNeeds(report.stacks, check);
  const noSource = report.sources.length === 0;
  const list = (items: readonly StackDrift[]) => (
    <ReportRows>
      {items.map((s) => {
        const config = configOf(check, stackKey(s));
        const why = stackWords(s, config);
        return (
          <ReportRow
            key={stackKey(s)}
            subject={stackKey(s)}
            href={stackDriftAddress(s.host, s.stack)}
            icon={Layers}
            iconLabel="Stack"
            name={s.stack}
            note={<span className="mono">{s.host}</span>}
            why={why || undefined}
            flagged={needs.includes(s)}
            trailing={
              why
                ? undefined
                : s.declared === "in-sync"
                  ? "Matches what is declared"
                  : "Not known yet"
            }
          />
        );
      })}
    </ReportRows>
  );
  return (
    <ReportFrame
      title="Drift"
      sentence={
        noSource
          ? "No desired-state source is configured."
          : driftReportSentence(report.stacks, check)
      }
      readAt={report.readAt}
      sources={report.sources.map((s) => ({
        name: s.id,
        reachable: s.ok,
        lastReadAt: s.readAt,
        detail: [`${s.adapter}, ${s.role}`, s.error].filter(Boolean).join(": "),
      }))}
      nowMs={nowMs}
      needsCount={needs.length}
      allCount={report.stacks.length}
      sourcesTestId="drift-sources"
      aside={
        <LastChecked
          lastCheck={report.lastCheck}
          loaded={report.loadedCheck ?? null}
          nowMs={nowMs}
        />
      }
      needs={list(needs)}
      all={
        <div className="space-y-6">
          {list(report.stacks)}
          <InfrastructureSection
            workspaces={report.workspaces}
            checked={report.lastCheck !== undefined}
          />
        </div>
      }
      emptyAll={
        noSource
          ? "No desired-state source is configured. Add one to compare what is declared with what runs (see docs/desired-state.md)."
          : "No source or runtime reports a stack."
      }
    />
  );
}
