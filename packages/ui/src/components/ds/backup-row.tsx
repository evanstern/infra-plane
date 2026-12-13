import type { SubjectStateView } from "@infra-plane/contracts";
import { Link } from "react-router";
import { formatAgo } from "../../lib/format";
import { cn } from "../../lib/utils";
import { TableCell, TableRow } from "../ui/table";
import { BackupFlagBadge, VerificationBadge } from "./backup-badges";
import { BackupJobList } from "./backup-schedule";
import { SizeTrend } from "./size-trend";
import { StaleMarker } from "./stale-marker";
import { StatusBadge } from "./status-badge";

/**
 * Where a subject's detail page lives: a VM's Backups tab, else the report's subject page. The
 * key holds a colon, so it is encoded.
 */
export const subjectPath = (key: string): string => {
  const vm = /^vm:(\d+)$/.exec(key);
  return vm ? `/estate/vms/${vm[1]}/backups` : `/estate/reports/backups/${encodeURIComponent(key)}`;
};

/**
 * One row of the Backups table (FR-012 to FR-015): the subject and its kind, the newest backup
 * with age and outcome, verification, size trend, flags and proof age. `nowMs` comes from the
 * page, so the row never reads the clock during a server render.
 */
export function BackupRow({
  row,
  nowMs,
  readAt,
  showSchedule = false,
}: {
  row: SubjectStateView;
  nowMs: number;
  readAt?: string | null;
  /** Spec 109: a Schedule cell, when some source reports its scheduled jobs. */
  showSchedule?: boolean;
}) {
  const { subject, newest, proof, flags } = row;
  const passed = proof.newestPassed;
  const failedNewest = !passed && proof.newest ? proof.newest : null;
  const proofText = passed
    ? proof.ageDays === null
      ? "passed"
      : `passed ${Math.floor(proof.ageDays)}d ago`
    : failedNewest
      ? `failed ${nowMs > 0 ? formatAgo(failedNewest.performedAt, nowMs) : failedNewest.performedAt}`
      : "never";
  return (
    <TableRow
      data-slot="backup-row"
      data-subject={subject.key}
      data-flagged={flags.length > 0 ? "true" : undefined}
      className={cn(row.stale && "bg-bg-sunken text-fg-muted")}
    >
      <TableCell>
        <Link to={subjectPath(subject.key)} className="font-medium underline">
          {subject.name}
        </Link>{" "}
        <span className="mono text-sm text-fg-muted">{subject.key}</span>
        {subject.origin === "orphaned" ? (
          <span className="ml-1 text-sm text-fg-muted">(not in inventory)</span>
        ) : null}
        {subject.origin === "undeclared" ? (
          <span className="ml-1 text-sm text-fg-muted">(not declared)</span>
        ) : null}
      </TableCell>
      <TableCell>{subject.kind}</TableCell>
      <TableCell>
        {newest ? (
          <>
            <span>{nowMs > 0 ? formatAgo(newest.at, nowMs) : newest.at}</span>{" "}
            <span className="text-sm text-fg-muted">{newest.outcome}</span>
          </>
        ) : (
          <span className="text-fg-muted">{subject.notBackedUp ?? "no backup"}</span>
        )}
        {row.stale ? (
          <>
            {" "}
            <StaleMarker confirmedAt={readAt ?? null} nowMs={nowMs} compact />
          </>
        ) : null}
      </TableCell>
      <TableCell>
        {newest ? <VerificationBadge verification={newest.verification} /> : "-"}
      </TableCell>
      <TableCell>
        <SizeTrend sizes={row.sizeTrend} />
      </TableCell>
      {showSchedule ? (
        <TableCell data-slot="backup-schedule">
          {row.jobs !== undefined && row.jobs.length > 0 ? (
            <BackupJobList jobs={row.jobs} />
          ) : (
            <span className="text-fg-muted">{subject.kind === "vm" ? "no job" : "-"}</span>
          )}
        </TableCell>
      ) : null}
      <TableCell>
        <span className="flex flex-wrap gap-1">
          {flags.length === 0 ? (
            <span className="text-sm text-fg-muted">none</span>
          ) : (
            flags.map((f) => <BackupFlagBadge key={f} flag={f} />)
          )}
        </span>
      </TableCell>
      <TableCell>
        {passed || failedNewest ? (
          <span className="inline-flex flex-wrap items-center gap-1">
            <StatusBadge family="Restore proof" state={passed ? "passed" : "failed"} />
            <span className="text-sm">{proofText}</span>
          </span>
        ) : (
          <span className="text-fg-muted">never</span>
        )}
      </TableCell>
    </TableRow>
  );
}
