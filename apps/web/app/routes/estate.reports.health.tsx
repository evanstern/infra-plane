import { CHECK_STATES, type CheckState } from "@infra-plane/contracts";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useState } from "react";
import {
  ChecksSection,
  FindingsSection,
  HostsSection,
  SourcesLine,
} from "~/components/health/health-sections";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getHealthReport, type HealthReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { filterChecks } from "~/lib/health";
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
  const [state, setState] = useState<CheckState | "">("");
  const [source, setSource] = useState("");
  const checks = filterChecks(report.checks, { state, source });
  const monitored = report.sources.length > 0 || report.checks.length > 0;
  // A finding is a problem with the checks themselves, so it stays whatever the filters say.
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Health</h1>
      <SourcesLine sources={report.sources} nowMs={nowMs} />
      {monitored ? null : (
        <p className="text-sm text-muted-foreground">
          Nothing is monitored. Add a health source or a runtime host (see docs/deploy.md).
        </p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="health-state">State</Label>
          <select
            id="health-state"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={state}
            onChange={(e) => setState(e.target.value as CheckState | "")}
          >
            <option value="">All states</option>
            {CHECK_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="health-source">Source</Label>
          <select
            id="health-source"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">All sources</option>
            {Array.from(new Set(report.checks.map((c) => c.source))).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ChecksSection checks={checks} nowMs={nowMs} empty="No checks match." />
      <FindingsSection
        findings={report.findings}
        heading="Checks that need attention"
        empty="Nothing needs attention: every check runs, can fail, and is placed."
      />
      <HostsSection metrics={report.metrics} />
    </section>
  );
}
