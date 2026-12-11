import { BackupFlagBadge, VerificationBadge } from "@infra-plane/ui/components/ds/backup-badges";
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
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  createBackupPlan,
  formatTime,
  getBackupCapabilities,
  getBackupSubject,
  isSignedOut,
  loadSignedIn,
  planPath,
  type RecordProofRequest,
  recordRestoreProof,
  type SignedOut,
} from "~/lib/api";
import type { Route } from "./+types/estate.reports.backups.$key";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Backups ${params.key} - infra-plane` }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    // React Router decodes the param; the API client encodes it again.
    const key = params.key;
    try {
      const [detail, canBackUp] = await Promise.all([
        getBackupSubject(key),
        getBackupCapabilities().then(
          (c) => c.backupsCreate,
          () => false,
        ),
      ]);
      return { key, detail, canBackUp, missing: false as const };
    } catch (e) {
      // An unknown or malformed key reads as "not found" on the page.
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) {
        return { key, detail: null, canBackUp: false, missing: true as const };
      }
      throw e;
    }
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Backups</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function BackupSubjectPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <BackupSubjectView loaderData={loaderData} />;
}

function BackupSubjectView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const { key, detail, canBackUp } = loaderData;
  const csrf = useCsrf();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false);

  if (!detail) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">Subject not found</h1>
        <p className="text-sm text-muted-foreground">No backup subject has the key {key}.</p>
        <Link to="/estate/reports/backups" className="text-sm underline">
          Back to backups
        </Link>
      </section>
    );
  }

  const { subject, state, recent, proofs } = detail;
  const vmid = subject.kind === "vm" ? Number(subject.key.slice("vm:".length)) : null;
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
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{subject.name}</h1>
        <span className="mono text-sm text-muted-foreground">{subject.key}</span>
        <span className="text-sm text-muted-foreground">{subject.kind}</span>
        {state.flags.length === 0 ? (
          <span className="text-sm text-muted-foreground">no flags</span>
        ) : (
          state.flags.map((f) => <BackupFlagBadge key={f} flag={f} />)
        )}
        <div className="ml-auto flex items-center gap-3">
          {vmid !== null && subject.origin !== "orphaned" ? (
            <Link to={`/estate/vms/${vmid}`} className="text-sm underline">
              VM details
            </Link>
          ) : null}
          {showBackUp ? (
            <Button type="button" size="sm" disabled={busy} onClick={() => void backUp()}>
              Back up now
            </Button>
          ) : null}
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
      {subject.notBackedUp ? (
        <p className="text-sm text-muted-foreground">Not backed up: {subject.notBackedUp}</p>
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
                  <TableHead>Verification</TableHead>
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
                      <VerificationBadge verification={b.verification} />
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
                  <TableRow key={p.id}>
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
                    <TableCell className="whitespace-pre-wrap">{p.checks}</TableCell>
                    <TableCell>{p.author.actor}</TableCell>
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
