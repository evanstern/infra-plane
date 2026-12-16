import type { SubjectStateView, SubjectView } from "@infra-plane/contracts";
import { formatBytes } from "@infra-plane/ui/components/ds/size-trend";
import { StaleMarker } from "@infra-plane/ui/components/ds/stale-marker";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { cn } from "@infra-plane/ui/lib/utils";
import { Box, Server } from "lucide-react";
import { Link } from "react-router";
import { backupFlagWords, backupProofWords } from "~/lib/backup-flags-words";

/**
 * Where a row opens: the subject's own Backups tab when it has an entity page (a VM in the
 * inventory, a service the catalog has), else the report's subject page. "Declared" only says the
 * backup subjects file names it, so a service links to its tab only when `serviceName` (the
 * catalog service that answers to the subject) is given. The key holds a colon, so the fallback
 * encodes it.
 */
export function backupRowPath(subject: SubjectView, serviceName?: string | null): string {
  const vm = /^vm:(\d+)$/.exec(subject.key);
  if (vm && subject.origin === "inventory") return `/estate/vms/${vm[1]}/backups`;
  if (subject.kind === "service" && serviceName) {
    return `/estate/services/${encodeURIComponent(serviceName)}/backups`;
  }
  return `/estate/reports/backups/${encodeURIComponent(subject.key)}`;
}

/**
 * One row of the Backups report (spec 158): the kind as an icon, the subject, its last backup with
 * its size, and its restore proof. On Needs you the words of what is wrong follow the subject. The
 * whole row is a link. `nowMs` comes from the page, so the row never reads the clock itself.
 */
export function BackupReportRow({
  row,
  nowMs,
  readAt,
  showWhy,
  serviceName = null,
}: {
  row: SubjectStateView;
  nowMs: number;
  readAt: string | null;
  showWhy: boolean;
  /** The catalog service that answers to this subject, when there is one. */
  serviceName?: string | null;
}) {
  const { subject, newest, proof, flags } = row;
  const why = showWhy ? backupFlagWords(row, nowMs) : "";
  const proofShown = proof.newestPassed !== null || proof.newest !== null;
  const KindIcon = subject.kind === "vm" ? Server : Box;
  const kindLabel = subject.kind === "vm" ? "VM" : "Service";
  return (
    <li>
      <Link
        to={backupRowPath(subject, serviceName)}
        data-slot="backup-row"
        data-subject={subject.key}
        data-flagged={flags.length > 0 ? "true" : undefined}
        className={cn(
          "flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 hover:bg-muted/50 focus-visible:bg-muted/50",
          row.stale && "bg-bg-sunken text-fg-muted",
        )}
      >
        <KindIcon
          role="img"
          aria-label={kindLabel}
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 basis-48">
          <span className="font-medium">{subject.name}</span>
          {subject.origin === "orphaned" ? (
            <span className="ml-1 text-sm text-fg-muted">(not in inventory)</span>
          ) : null}
          {subject.origin === "undeclared" ? (
            <span className="ml-1 text-sm text-fg-muted">(not declared)</span>
          ) : null}
          {why ? (
            <span data-slot="backup-why" className="block text-sm text-destructive">
              {why}
            </span>
          ) : null}
        </span>
        <span className="text-sm text-muted-foreground">
          {newest ? (
            <>
              Backed up {nowMs > 0 ? formatAgo(newest.at, nowMs) : newest.at}
              {newest.sizeBytes !== null ? ` · ${formatBytes(newest.sizeBytes)}` : ""}
            </>
          ) : (
            (subject.notBackedUp ?? "No backup")
          )}
          {row.stale ? (
            <>
              {" "}
              <StaleMarker confirmedAt={readAt} nowMs={nowMs} compact />
            </>
          ) : null}
        </span>
        <span className="inline-flex items-center gap-1 text-sm">
          {proofShown ? (
            <>
              <StatusBadge
                family="Restore proof"
                state={proof.newestPassed ? "passed" : "failed"}
              />{" "}
              {/* The badge says passed or failed; the words after it say when. */}
              <span>{backupProofWords(proof, nowMs).replace(/^(passed|failed)\s*/, "")}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Restore never proved</span>
          )}
        </span>
      </Link>
    </li>
  );
}
