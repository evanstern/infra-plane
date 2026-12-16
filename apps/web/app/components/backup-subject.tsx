import type { RestoreProofView } from "@infra-plane/contracts";
import {
  BackupFlagBadge,
  SourceCheckBadge,
  SourceCheckHead,
} from "@infra-plane/ui/components/ds/backup-badges";
import { BackupJobList } from "@infra-plane/ui/components/ds/backup-schedule";
import { ProofForm } from "@infra-plane/ui/components/ds/proof-form";
import { formatBytes } from "@infra-plane/ui/components/ds/size-trend";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useState } from "react";
import { Link, useNavigate, useRevalidator } from "react-router";
import { useDrillPlan } from "~/components/backups/drill-links";
import {
  DRILLS_NOT_CONFIGURED,
  DrillChecks,
  latestDrillProof,
  useDrills,
} from "~/components/backups/drills-section";
import { TreeButton } from "~/components/shell/tree-drawer";
import { useCsrf } from "~/components/vm-actions";
import {
  createBackupPlan,
  formatTime,
  planPath,
  type RecordProofRequest,
  recordRestoreProof,
  type SubjectDetail,
} from "~/lib/api";
import { backupSentence } from "~/lib/backup-sentence";
import { useNowMs } from "~/lib/use-now";

export interface BackupSubjectData {
  key: string;
  detail: SubjectDetail | null;
  canBackUp: boolean;
}

/**
 * The backup subject page: recent backups, restore proofs and the proof form. Shown as a page of
 * the Backups report and as the Backups tab of a VM (`embedded`, where the VM's own header
 * already names the subject).
 */
export function BackupSubjectView({
  loaderData,
  embedded = false,
}: {
  loaderData: BackupSubjectData;
  embedded?: boolean;
}) {
  const { key, detail, canBackUp } = loaderData;
  if (detail) return <LoadedSubject detail={detail} canBackUp={canBackUp} embedded={embedded} />;
  return (
    <section className="space-y-4">
      {embedded ? null : <TreeButton />}
      {embedded ? (
        <h2 className="text-xl font-semibold">Subject not found</h2>
      ) : (
        <h1 className="text-2xl font-semibold">Subject not found</h1>
      )}
      <p className="text-sm text-muted-foreground">No backup subject has the key {key}.</p>
      <Link to="/estate/reports/backups" className="text-sm underline">
        Back to backups
      </Link>
    </section>
  );
}

function LoadedSubject({
  detail,
  canBackUp,
  embedded,
}: {
  detail: SubjectDetail;
  canBackUp: boolean;
  embedded: boolean;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const nowMs = useNowMs() || Date.now();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false);
  const { subject, state, recent, proofs } = detail;
  // Drills belong to a VM that is in the inventory and to a service; an orphaned VM has none.
  const drills = useDrills(
    subject.kind === "vm" && subject.origin === "orphaned" ? null : subject.key,
  );
  const drillsConfigured = drills?.configured === true;
  const vmid = subject.kind === "vm" ? Number(subject.key.slice("vm:".length)) : null;
  const drillPlan = useDrillPlan(vmid ?? subject.key, drillsConfigured);
  const sentence = backupSentence({
    subject,
    state,
    recent,
    proofs,
    drillProof: latestDrillProof(drills),
    nowMs,
  });
  const showBackUp = canBackUp && vmid !== null && subject.origin !== "orphaned";

  async function backUp() {
    if (vmid === null) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createBackupPlan(vmid, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  async function record(input: RecordProofRequest) {
    setBusy(true);
    setProofError(null);
    setRecorded(false);
    try {
      await recordRestoreProof(subject.key, input, csrf);
      setRecorded(true);
      await revalidator.revalidate();
    } catch (e) {
      setProofError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      {embedded ? null : <TreeButton />}
      <div className="flex flex-wrap items-center gap-3">
        {embedded ? null : <h1 className="text-2xl font-semibold">{subject.name}</h1>}
        <span className="mono text-sm text-muted-foreground">{subject.key}</span>
        <span className="text-sm text-muted-foreground">{subject.kind}</span>
        {state.flags.length === 0 ? (
          <span className="text-sm text-muted-foreground">no flags</span>
        ) : (
          state.flags.map((f) => <BackupFlagBadge key={f} flag={f} />)
        )}
        {!embedded && vmid !== null && subject.origin !== "orphaned" ? (
          <Link to={`/estate/vms/${vmid}`} className="ml-auto text-sm underline">
            VM details
          </Link>
        ) : null}
      </div>

      <div data-slot="backup-brief" className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <p className="min-w-0 flex-1 basis-96 text-base">
          {sentence.map((part, i) =>
            part.strong ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sentence, rebuilt whole
              <span key={i} className="font-semibold">
                {part.text}
              </span>
            ) : (
              part.text
            ),
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {drillsConfigured ? (
            <Button type="button" disabled={drillPlan.busy} onClick={() => void drillPlan.plan()}>
              Run a restore drill
            </Button>
          ) : null}
          {showBackUp ? (
            <Button
              type="button"
              variant={drillsConfigured ? "outline" : "default"}
              disabled={busy}
              onClick={() => void backUp()}
            >
              Back up now
            </Button>
          ) : null}
        </div>
      </div>

      {error || drillPlan.error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error ?? drillPlan.error}
        </p>
      ) : null}

      {drills !== null ? (
        <section id="drills" aria-label="Drills" className="scroll-mt-20 space-y-2">
          <h2 className="text-lg font-semibold">Drills</h2>
          {drills.configured ? (
            <DrillChecks view={drills} subject={subject.key} nowMs={nowMs} />
          ) : (
            <p className="text-sm text-muted-foreground">{DRILLS_NOT_CONFIGURED}</p>
          )}
        </section>
      ) : null}

      {subject.kind === "vm" && subject.origin !== "orphaned" ? (
        <Card data-slot="backup-schedule">
          <CardHeader>
            <CardTitle>
              <h2>Schedule</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {state.jobs !== undefined && state.jobs.length > 0 ? (
              <BackupJobList jobs={state.jobs} />
            ) : state.flags.includes("unscheduled") ? (
              <p className="text-sm text-muted-foreground">
                Not scheduled: no enabled backup job covers this VM.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                No scheduled job is known for this VM.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Recent backups</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No backup has been seen for this subject.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Taken</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead>Size</TableHead>
                  <SourceCheckHead />
                  <TableHead>Restore proof</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((b) => (
                  <TableRow key={`${b.sourceName}:${b.id}`}>
                    <TableCell>{formatTime(b.at)}</TableCell>
                    <TableCell className="mono">{b.sourceName}</TableCell>
                    <TableCell>{b.outcome}</TableCell>
                    <TableCell>{formatBytes(b.sizeBytes)}</TableCell>
                    <TableCell>
                      <SourceCheckBadge verification={b.verification} />
                    </TableCell>
                    <TableCell>
                      <BackupProofCell proof={newestProofFor(proofs, b)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Restore proofs</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {proofs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No restore has been proven for this subject.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Restored</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead>Backup</TableHead>
                  <TableHead>Restored to</TableHead>
                  <TableHead>Checks</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {proofs.map((p) => (
                  <TableRow key={p.id} id={`proof-${p.id}`} className="scroll-mt-20">
                    <TableCell>{formatTime(p.performedAt)}</TableCell>
                    <TableCell>
                      <StatusBadge
                        family="Restore proof"
                        state={p.outcome}
                        aria-label={`Restore ${p.outcome}`}
                      />
                    </TableCell>
                    <TableCell>
                      <span className="mono">{p.backupId}</span>{" "}
                      <span className="text-sm text-muted-foreground">
                        taken {formatTime(p.backupAt)}
                      </span>
                      {p.backupGone ? (
                        <p className="text-sm text-muted-foreground">
                          This backup no longer exists at its source.
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell>{p.restoredTo}</TableCell>
                    <TableCell>
                      <ProofChecks checks={p.checks} evidence={p.evidence} />
                    </TableCell>
                    <TableCell>
                      {p.author.kind === "drill" ? (
                        <Link to={planPath(p.author.planId)} className="underline">
                          by drill
                        </Link>
                      ) : (
                        p.author.actor
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card id="restore-proof" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>
            <h2>Record restore proof</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {recorded ? (
            <p role="status" className="text-sm">
              Restore proof recorded.
            </p>
          ) : null}
          <ProofForm
            backups={recent}
            busy={busy}
            error={proofError}
            onSubmit={(r) => void record(r)}
          />
        </CardContent>
      </Card>
    </section>
  );
}

/** The newest proof recorded against one backup, matched by source name and backup id. */
function newestProofFor(proofs: RestoreProofView[], b: { sourceName: string; id: string }) {
  let newest: RestoreProofView | null = null;
  for (const p of proofs) {
    if (p.backupSourceName !== b.sourceName || p.backupId !== b.id) continue;
    if (newest === null || Date.parse(p.performedAt) > Date.parse(newest.performedAt)) newest = p;
  }
  return newest;
}

/** The restore proof cell of a backup row: the outcome pill and date, linked to the proof's row. */
function BackupProofCell({ proof }: { proof: RestoreProofView | null }) {
  if (!proof) return <span className="text-sm text-muted-foreground">No proof</span>;
  return (
    <a href={`#proof-${proof.id}`} className="inline-flex flex-wrap items-center gap-1">
      <StatusBadge
        family="Restore proof"
        state={proof.outcome}
        aria-label={`Restore ${proof.outcome}`}
      />
      <span className="text-sm">{formatTime(proof.performedAt)}</span>
    </a>
  );
}

/**
 * A proof's checks, one per line ("database postgres: passed", "command x: failed (advisory)"),
 * and, for a drill's proof, the detail each check recorded behind a disclosure (spec 067 D9).
 */
function ProofChecks({ checks, evidence }: { checks: string; evidence: string }) {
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
