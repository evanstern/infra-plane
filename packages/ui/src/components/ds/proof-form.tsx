import type { BackupView, RecordProofRequest } from "@infra-plane/contracts";
import { useId, useState } from "react";
import { formatTime, useTimeFormat } from "../../lib/format";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-2";

/** The value the backup picker holds: the source and the backup id, kept apart by a tab. */
const pick = (b: BackupView) => `${b.sourceName}\t${b.id}`;

/**
 * The "Record restore proof" form (FR-016): which backup was restored, when, where to, what was
 * checked, the outcome and the evidence. The form validates nothing the server decides; it
 * hands the request to `onSubmit` and shows the error the screen passes back.
 */
export function ProofForm({
  backups,
  busy = false,
  error = null,
  onSubmit,
}: {
  backups: readonly BackupView[];
  busy?: boolean;
  error?: string | null;
  onSubmit: (request: RecordProofRequest) => void;
}) {
  const id = useId();
  const timeFormat = useTimeFormat();
  const [backup, setBackup] = useState(backups[0] ? pick(backups[0]) : "");
  const [performedAt, setPerformedAt] = useState("");
  const [restoredTo, setRestoredTo] = useState("");
  const [checks, setChecks] = useState("");
  const [outcome, setOutcome] = useState<"passed" | "failed">("passed");
  const [evidence, setEvidence] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const [backupSourceName, backupId] = backup.split("\t");
    if (!backupSourceName || !backupId) return;
    // A datetime-local value has no zone; the browser reads it as local time.
    const when = performedAt ? new Date(performedAt) : new Date();
    onSubmit({
      backupSourceName,
      backupId,
      performedAt: when.toISOString(),
      restoredTo,
      checks,
      outcome,
      evidence,
    });
  }

  if (backups.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        There is no backup to prove. A restore proof names the backup it restored.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-4" aria-label="Record restore proof">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-backup`}>Backup restored</Label>
        <select
          id={`${id}-backup`}
          required
          className={selectClass}
          value={backup}
          onChange={(e) => setBackup(e.target.value)}
        >
          {backups.map((b) => (
            <option key={pick(b)} value={pick(b)}>
              {formatTime(b.at, timeFormat)} ({b.sourceName}, {b.id})
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-when`}>When the restore ran</Label>
        <Input
          id={`${id}-when`}
          type="datetime-local"
          value={performedAt}
          onChange={(e) => setPerformedAt(e.target.value)}
          aria-describedby={`${id}-when-help`}
        />
        <p id={`${id}-when-help`} className="text-xs text-muted-foreground">
          Local time. Leave empty for now.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-to`}>Restored to</Label>
        <Input
          id={`${id}-to`}
          required
          maxLength={200}
          value={restoredTo}
          onChange={(e) => setRestoredTo(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-checks`}>What you checked</Label>
        <Textarea
          id={`${id}-checks`}
          required
          maxLength={2000}
          value={checks}
          onChange={(e) => setChecks(e.target.value)}
        />
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Outcome</legend>
        {(["passed", "failed"] as const).map((o) => (
          <div key={o} className="flex items-center gap-2">
            <input
              id={`${id}-${o}`}
              type="radio"
              name={`${id}-outcome`}
              checked={outcome === o}
              onChange={() => setOutcome(o)}
            />
            <Label htmlFor={`${id}-${o}`}>{o === "passed" ? "Passed" : "Failed"}</Label>
          </div>
        ))}
      </fieldset>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-evidence`}>Evidence</Label>
        <Textarea
          id={`${id}-evidence`}
          maxLength={10000}
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
          aria-describedby={`${id}-evidence-help`}
        />
        <p id={`${id}-evidence-help`} className="text-xs text-muted-foreground">
          Optional. Command output or notes. At most 10000 characters.
        </p>
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        Record restore proof
      </Button>
    </form>
  );
}
