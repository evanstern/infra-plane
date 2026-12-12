import type { StackDrift } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { FindingList, UnitsTable } from "~/components/drift/drift-sections";

/** The Changes tab's "Declared vs running" section (spec 056 US2): per unit, then the findings. */
export function StackDriftSection({ drift }: { drift: StackDrift }) {
  const onHost = drift.onHost !== null;
  return (
    <section aria-label="Declared vs running" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Declared vs running</h2>
        <StatusBadge family="Drift" state={drift.declared} detail="declared" />
        {drift.onHost ? <StatusBadge family="Drift" state={drift.onHost} detail="on host" /> : null}
        {drift.running ? (
          <StatusBadge family="Drift" state={drift.running} detail="running" />
        ) : null}
      </div>
      {drift.units.length > 0 ? (
        <UnitsTable units={drift.units} onHost={onHost} label="Units" />
      ) : (
        <p className="text-sm text-muted-foreground">No unit is declared or running here.</p>
      )}
      {drift.findings.length > 0 ? (
        <FindingList findings={drift.findings} label="Findings" />
      ) : (
        <p className="text-sm text-muted-foreground">Declared and running agree.</p>
      )}
    </section>
  );
}
