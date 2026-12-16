import { BackupJobList } from "@infra-plane/ui/components/ds/backup-schedule";
import { ProofForm } from "@infra-plane/ui/components/ds/proof-form";
import { Button } from "@infra-plane/ui/components/ui/button";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useRevalidator } from "react-router";
import { BackupList } from "~/components/backups/backup-list";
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
 * The backup subject view (spec 157): one sentence and two buttons, one list of backups with each
 * restore proof inside its backup, and a short footer of closed items (what a drill checks, the
 * schedule, record a restore by hand). Shown as a page of the Backups report and as the Backups
 * tab of a VM or a service (`embedded`, where the page's own header already names the subject).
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
  const { hash } = useLocation();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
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

  // An address that names a footer item (`#restore-proof`, `#drills`) opens it and scrolls to it.
  // Drills load after the first render, so the effect runs again when they arrive.
  const drillsLoaded = drills !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reruns when the hash or the drills read changes
  useEffect(() => {
    const id = decodeURIComponent(hash.slice(1));
    if (!FOOTER_IDS.includes(id)) return;
    setOpen((o) => new Set(o).add(id));
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView?.(), 0);
    return () => clearTimeout(t);
  }, [hash, drillsLoaded]);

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
      {embedded ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{subject.name}</h1>
          <span className="mono text-sm text-muted-foreground">{subject.key}</span>
          <span className="text-sm text-muted-foreground">{subject.kind}</span>
          {vmid !== null && subject.origin !== "orphaned" ? (
            <Link to={`/estate/vms/${vmid}`} className="ml-auto text-sm underline">
              VM details
            </Link>
          ) : null}
        </div>
      )}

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

      <section aria-label="Backups" className="space-y-2">
        <h2 className="text-lg font-semibold">
          Backups <span className="text-sm font-normal text-muted-foreground">newest first</span>
        </h2>
        <BackupList recent={recent} proofs={proofs} nowMs={nowMs} hash={hash} />
      </section>

      <ul data-slot="backup-footer" className="space-y-2 text-sm">
        {drills === null ? null : drills.configured ? (
          <FooterItem id="drills" title="What a drill checks" open={open} setOpen={setOpen}>
            <DrillChecks view={drills} subject={subject.key} nowMs={nowMs} />
          </FooterItem>
        ) : (
          <li id="drills" className="text-muted-foreground">
            {DRILLS_NOT_CONFIGURED}
          </li>
        )}
        <FooterItem id="schedule" title="The schedule" open={open} setOpen={setOpen}>
          {state.jobs !== undefined && state.jobs.length > 0 ? (
            <BackupJobList jobs={state.jobs} />
          ) : state.flags.includes("unscheduled") ? (
            <p className="text-muted-foreground">
              Not scheduled: no enabled backup job covers this{" "}
              {subject.kind === "vm" ? "VM" : "service"}.
            </p>
          ) : subject.kind === "vm" ? (
            <p className="text-muted-foreground">No scheduled job is known for this VM.</p>
          ) : (
            <p className="text-muted-foreground">
              A backup is expected every {subject.intervalHours} hours.
            </p>
          )}
        </FooterItem>
        <FooterItem
          id="restore-proof"
          title="Record a restore you did by hand"
          open={open}
          setOpen={setOpen}
        >
          <div className="space-y-3">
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
          </div>
        </FooterItem>
      </ul>
    </section>
  );
}

const FOOTER_IDS = ["drills", "schedule", "restore-proof"];

/** One closed-by-default item of the footer: a `<details>` the address can open by its id. */
function FooterItem({
  id,
  title,
  open,
  setOpen,
  children,
}: {
  id: string;
  title: string;
  open: ReadonlySet<string>;
  setOpen: (next: (o: ReadonlySet<string>) => ReadonlySet<string>) => void;
  children: ReactNode;
}) {
  return (
    <li>
      <details
        id={id}
        open={open.has(id)}
        onToggle={(e) => {
          const isOpen = e.currentTarget.open;
          setOpen((o) => {
            if (o.has(id) === isOpen) return o;
            const next = new Set(o);
            if (isOpen) next.add(id);
            else next.delete(id);
            return next;
          });
        }}
        className="scroll-mt-20"
      >
        <summary className="cursor-pointer font-medium">{title}</summary>
        <div className="pt-2 pl-4">{children}</div>
      </details>
    </li>
  );
}
