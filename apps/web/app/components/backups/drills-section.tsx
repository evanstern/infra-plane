// The Drills section of a VM's Backups tab (spec 049 D7): the latest drill with its outcome, the
// "Plan a drill" action, the declared checks, and the not-configured and empty states. It reads
// the drills itself, so a failed read shows nothing and the rest of the tab stands on its own.
import type { DrillsResponse } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getDrills, planPath } from "~/lib/api";
import { useDrillPlan } from "./drill-links";

export function DrillsSection({
  subject,
  vmid,
  nowMs,
}: {
  subject: string;
  vmid: number;
  nowMs: number;
}) {
  const [view, setView] = useState<DrillsResponse | null>(null);
  const { busy, error, plan } = useDrillPlan(vmid, view?.configured === true);
  useEffect(() => {
    let cancelled = false;
    getDrills(subject).then(
      (v) => {
        if (!cancelled) setView(v);
      },
      () => {
        // A failed read shows nothing: the rest of the tab stands on its own.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [subject]);
  if (view === null) return null;

  const heading = <h2 className="text-lg font-semibold">Drills</h2>;
  if (!view.configured) {
    return (
      <section id="drills" aria-label="Drills" className="scroll-mt-20 space-y-2">
        {heading}
        <p className="text-sm text-muted-foreground">
          Restore drills are not configured (see docs/restore-drills.md).
        </p>
      </section>
    );
  }

  const latest = view.drills[0] ?? null;
  const declared = view.declared.find((d) => d.subject === subject) ?? null;
  const proofOutcome = latest?.proof?.outcome ?? (latest?.outcome === "failed" ? "failed" : null);
  return (
    <section id="drills" aria-label="Drills" className="scroll-mt-20 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {heading}
        <div className="ml-auto">
          <Button type="button" size="sm" disabled={busy} onClick={() => void plan()}>
            Plan a drill
          </Button>
        </div>
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {latest === null ? (
        <p className="text-sm text-muted-foreground">No drill has run for this VM yet.</p>
      ) : (
        <div className="space-y-1 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            {proofOutcome ? (
              <StatusBadge
                family="Restore proof"
                state={proofOutcome}
                aria-label={`Drill ${proofOutcome}`}
              />
            ) : (
              <span>{latest.status}</span>
            )}
            <span className="text-muted-foreground">
              ran {formatAgo(latest.endedAt ?? latest.createdAt, nowMs)}
            </span>
            <Link to={planPath(latest.planId)} className="underline underline-offset-2">
              Open the drill plan
            </Link>
          </div>
          {latest.failedChecks.length > 0 ? (
            <p className="text-muted-foreground">Failed: {latest.failedChecks.join(", ")}</p>
          ) : null}
          {latest.teardownFailed ? (
            <p className="text-muted-foreground">The tear-down did not finish.</p>
          ) : null}
        </div>
      )}

      <div className="space-y-1 text-sm">
        <h3 className="font-semibold">Checks</h3>
        {declared && declared.files.length > 0 ? (
          <ul aria-label="Declared checks">
            <li>Boot and guest agent</li>
            {declared.files.map((f) => (
              <li key={f.path}>
                File <span className="mono">{f.path}</span>
                {f.sha256 ? " with its checksum" : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Boot and guest agent only.</p>
        )}
      </div>

      <p className="text-sm text-muted-foreground">
        To run drills on a schedule, add a schedule for Propose restore drills on{" "}
        <Link to="/agents" className="underline underline-offset-2">
          Agents
        </Link>
        .
      </p>
    </section>
  );
}
