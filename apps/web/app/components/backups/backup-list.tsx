// The one list of a subject's backups (spec 157): newest first, a row is a backup's time and size,
// and it opens in place to where it is stored, its file name, the store's check and its restore
// proof. A proof that matches no listed backup shows as a line under the list.
import type { BackupView, RestoreProofView } from "@infra-plane/contracts";
import { SourceCheckBadge } from "@infra-plane/ui/components/ds/backup-badges";
import { formatBytes } from "@infra-plane/ui/components/ds/size-trend";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { formatTime, planPath } from "~/lib/api";

/** How many backups show before "Show older backups". */
export const NEWEST_SHOWN = 10;

const backupKey = (b: { sourceName: string; id: string }) => `${b.sourceName}:${b.id}`;

/** The proofs recorded against one backup, matched by source name and backup id, newest first. */
export function proofsFor(proofs: RestoreProofView[], b: { sourceName: string; id: string }) {
  return proofs
    .filter((p) => p.backupSourceName === b.sourceName && p.backupId === b.id)
    .sort((x, y) => Date.parse(y.performedAt) - Date.parse(x.performedAt));
}

/** The newest proof recorded against one backup. */
export function newestProofFor(proofs: RestoreProofView[], b: { sourceName: string; id: string }) {
  return proofsFor(proofs, b)[0] ?? null;
}

export function BackupList({
  recent,
  proofs,
  nowMs,
  hash,
}: {
  recent: BackupView[];
  proofs: RestoreProofView[];
  nowMs: number;
  /** The location hash: `#proof-<id>` opens the backup that proof was made from. */
  hash: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const shown = showAll ? recent : recent.slice(0, NEWEST_SHOWN);
  const listed = new Set(recent.map(backupKey));
  const orphans = proofs.filter((p) => !listed.has(`${p.backupSourceName}:${p.backupId}`));

  useEffect(() => {
    if (!hash.startsWith("#proof-")) return;
    const id = decodeURIComponent(hash.slice("#proof-".length));
    const at = recent.findIndex((b) => proofsFor(proofs, b).some((p) => p.id === id));
    if (at < 0) return;
    if (at >= NEWEST_SHOWN) setShowAll(true);
    const row = recent[at];
    if (row) setOpened((o) => new Set(o).add(backupKey(row)));
    const t = setTimeout(
      () => document.getElementById(`proof-${id}`)?.scrollIntoView?.({ block: "center" }),
      0,
    );
    return () => clearTimeout(t);
  }, [hash, recent, proofs]);

  return (
    <div className="space-y-3">
      {recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">No backup has been seen for this subject.</p>
      ) : (
        <ol aria-label="Backups, newest first" className="divide-y rounded-md border">
          {shown.map((b) => {
            const key = backupKey(b);
            return (
              <li key={key}>
                <BackupItem
                  backup={b}
                  proofs={proofsFor(proofs, b)}
                  nowMs={nowMs}
                  open={opened.has(key)}
                  onToggle={(open) =>
                    setOpened((o) => {
                      const next = new Set(o);
                      if (open) next.add(key);
                      else next.delete(key);
                      return next;
                    })
                  }
                />
              </li>
            );
          })}
        </ol>
      )}
      {!showAll && recent.length > NEWEST_SHOWN ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
          Show older backups
        </Button>
      ) : null}
      {orphans.map((p) => (
        <div key={p.id} id={`proof-${p.id}`} className="scroll-mt-20 space-y-1 text-sm">
          <p>
            A restore was proved from a backup that is no longer listed:{" "}
            <span className="mono">{p.backupId}</span>, taken {formatTime(p.backupAt)}.
          </p>
          <ProofDetail proof={p} />
        </div>
      ))}
    </div>
  );
}

function BackupItem({
  backup: b,
  proofs,
  nowMs,
  open,
  onToggle,
}: {
  backup: BackupView;
  proofs: RestoreProofView[];
  nowMs: number;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  const newest = proofs[0] ?? null;
  return (
    <details
      data-slot="backup-item"
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
      className="group"
    >
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
        <time dateTime={b.at} title={formatTime(b.at)} className="font-medium">
          {formatAgo(b.at, nowMs)}
        </time>
        <span className="text-sm text-muted-foreground">{formatBytes(b.sizeBytes)}</span>
        {b.outcome === "ok" ? null : <span className="text-sm">{b.outcome}</span>}
        {newest ? (
          <span
            data-slot="proof-mark"
            className={
              newest.outcome === "passed"
                ? "text-sm font-medium"
                : "text-sm font-medium text-destructive"
            }
          >
            {newest.outcome === "passed" ? "restore proved" : "restore failed"}
          </span>
        ) : null}
      </summary>
      <div className="space-y-3 border-t px-3 py-3 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Stored in</dt>
          <dd className="mono">{b.sourceName}</dd>
          <dt className="text-muted-foreground">File name</dt>
          <dd className="mono break-all">{b.id}</dd>
          <dt className="text-muted-foreground">The store's check</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <SourceCheckBadge verification={b.verification} />
            {b.verification.reason ? (
              <span className="text-muted-foreground">{b.verification.reason}</span>
            ) : null}
          </dd>
        </dl>
        {proofs.length === 0 ? (
          <p className="text-muted-foreground">No restore proved from this backup</p>
        ) : (
          proofs.map((p) => <ProofDetail key={p.id} proof={p} />)
        )}
      </div>
    </details>
  );
}

/** One restore proof: outcome, when and where it was restored, its checks, and who made it. */
function ProofDetail({ proof: p }: { proof: RestoreProofView }) {
  return (
    <div id={`proof-${p.id}`} className="scroll-mt-20 space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge family="Restore proof" state={p.outcome} aria-label={`Restore ${p.outcome}`} />
        <span>{formatTime(p.performedAt)}</span>
        <span className="text-muted-foreground">restored to {p.restoredTo}</span>
        {p.author.kind === "drill" ? (
          <Link to={planPath(p.author.planId)} className="underline">
            by drill
          </Link>
        ) : (
          <span className="text-muted-foreground">by {p.author.actor}</span>
        )}
      </div>
      {p.backupGone ? (
        <p className="text-muted-foreground">This backup no longer exists at its source.</p>
      ) : null}
      <ProofChecks checks={p.checks} evidence={p.evidence} />
    </div>
  );
}

/**
 * A proof's checks, one per line ("database postgres: passed", "command x: failed (advisory)"),
 * and, for a drill's proof, the detail each check recorded behind a disclosure (spec 067 D9).
 */
export function ProofChecks({ checks, evidence }: { checks: string; evidence: string }) {
  const lines = checks.split("\n").filter((l) => l !== "");
  if (lines.length < 2 && evidence === "")
    return <span className="whitespace-pre-wrap">{checks}</span>;
  return (
    <div className="space-y-1">
      <ul aria-label="Proof checks">
        {lines.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered list of lines
          <li key={`${i}-${l}`}>{l}</li>
        ))}
      </ul>
      {evidence === "" ? null : (
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">Check detail</summary>
          <pre className="whitespace-pre-wrap">{evidence}</pre>
        </details>
      )}
    </div>
  );
}
