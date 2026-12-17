import type { AuditEntryView as AuditEntry, VerifyResult } from "@infra-plane/contracts";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { formatTime, planPath, useTimeFormat } from "../../lib/format";
import { formatJson } from "../../lib/format-json";
import { cn } from "../../lib/utils";
import { TableCell, TableRow } from "../ui/table";
import { ActorTag, toActorTag } from "./actor-tag";
import { StatusBadge } from "./status-badge";

/** `allowed` and `refused` belong to the audit family; the rest are plan outcomes. */
export function outcomeFamily(outcome: string): "Audit outcome" | "Outcome" {
  return outcome === "allowed" || outcome === "refused" || outcome === "input_required"
    ? "Audit outcome"
    : "Outcome";
}

const truncate = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max)}…` : value;

/**
 * One audit row (FR-015): seq, time, actor tag, surface, tool, target, outcome badge, the
 * truncated plan id and the hash prefix. `broken` marks the first entry the integrity check
 * could not verify.
 */
export function AuditRow({ entry, broken = false }: { entry: AuditEntry; broken?: boolean }) {
  const timeFormat = useTimeFormat();
  return (
    <TableRow
      data-slot="audit-row"
      data-broken={broken ? "true" : undefined}
      className={cn(broken && "bg-bg-broken shadow-[inset_3px_0_0_var(--ic-danger)]")}
    >
      <TableCell className={cn("mono", broken && "font-medium text-fg-danger")}>
        {entry.seq}
      </TableCell>
      <TableCell>{formatTime(entry.at, timeFormat)}</TableCell>
      <TableCell>
        <ActorTag {...toActorTag(entry.actor)} />
      </TableCell>
      <TableCell>
        <span className="mono rounded-xs border border-border-strong px-1.5 py-px text-micro text-fg-muted">
          {entry.surface}
        </span>
      </TableCell>
      <TableCell className="mono">{entry.tool}</TableCell>
      <TableCell className="mono max-w-[22ch] truncate text-sm" title={formatJson(entry.target)}>
        {entry.target ? JSON.stringify(entry.target) : "-"}
      </TableCell>
      <TableCell className="space-x-1">
        <StatusBadge family={outcomeFamily(entry.outcome)} state={entry.outcome} />
        {entry.reason ? <span className="text-fg-muted">({entry.reason})</span> : null}
      </TableCell>
      <TableCell className="mono text-sm">
        {entry.planId ? (
          <Link to={planPath(entry.planId)} title={entry.planId} className="underline">
            {truncate(entry.planId, 14)}
          </Link>
        ) : (
          "-"
        )}
      </TableCell>
      <TableCell className="mono text-sm text-fg-muted" title={entry.hash}>
        {entry.hash.slice(0, 8)}
      </TableCell>
    </TableRow>
  );
}

/**
 * The result of the integrity check. The banner's text is the whole message, so a screen reader
 * announces "Chain intact" or "Broken at entry #12: <reason>" and nothing else.
 */
export function IntegrityBanner({ result }: { result: VerifyResult }) {
  const Icon = result.intact ? ShieldCheck : ShieldAlert;
  return (
    <p
      role="status"
      data-slot="integrity-banner"
      data-intact={result.intact ? "true" : "false"}
      className={cn(
        "flex items-center gap-3 rounded-md px-4 py-2.5 text-base font-medium",
        result.intact ? "bg-pill-ok-bg text-pill-ok-fg" : "bg-pill-danger-bg text-pill-danger-fg",
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {result.intact
        ? "Chain intact"
        : `Broken at entry #${result.firstBrokenSeq}: ${result.reason}`}
    </p>
  );
}
