// The runbook page's one main button and its bands (spec 152): the start block before a run, the
// waiting band while a run is open, the done band when it finished.
import type { RunbookCellView, RunbookRunView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatDuration } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { formatTime } from "~/lib/api";
import {
  approveOnceLabel,
  commandCount,
  progressText,
  runbookPath,
  startSentence,
  waitingIndex,
} from "~/lib/runbooks";

/** HH:MM in the viewer's time zone. */
const clockTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const band = "space-y-1 rounded-md border border-l-[3px] bg-bg-sunken px-4 py-3 text-sm";

export function StartBlock({
  cells,
  intro,
  hostCommands,
  busy,
  onStart,
  approveOnce,
  onApproveOnce,
}: {
  cells: readonly RunbookCellView[];
  intro: string | null;
  hostCommands: "on" | "off";
  busy: boolean;
  onStart: () => void;
  /** ADR-0131: the chosen way to approve the commands; two or more commands offer the choice. */
  approveOnce: boolean;
  onApproveOnce: (once: boolean) => void;
}) {
  const hasCommand = cells.some((c) => c.kind === "command" && c.valid);
  const commands = commandCount(cells);
  return (
    <div className="space-y-3">
      {intro ? <p className="m-0 text-sm [overflow-wrap:anywhere]">{intro}</p> : null}
      <div data-slot="start-block" className="space-y-3 rounded-md border bg-bg-sunken p-4">
        <p className="m-0 text-sm font-medium">{startSentence(cells)}</p>
        {hasCommand && hostCommands === "off" ? (
          <p data-slot="host-commands-off" className="m-0 text-sm text-fg-muted">
            Host commands are off, so a command step cannot run (set IP_RUNBOOK_COMMANDS).
          </p>
        ) : null}
        {commands >= 2 && hostCommands === "on" ? (
          <fieldset data-slot="start-choice" className="m-0 grid gap-2 border-0 p-0">
            <legend className="sr-only">How to approve the commands</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="how-to-approve"
                checked={!approveOnce}
                onChange={() => onApproveOnce(false)}
              />
              Ask me at each command
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="how-to-approve"
                checked={approveOnce}
                onChange={() => onApproveOnce(true)}
              />
              {approveOnceLabel(commands)}
            </label>
          </fieldset>
        ) : null}
        <Button type="button" disabled={busy} onClick={onStart}>
          Start the run
        </Button>
      </div>
    </div>
  );
}

/** Shared by both bands: the pinned-version note when the document changed since the run began. */
function ChangedNote({ run }: { run: RunbookRunView }) {
  if (!run.documentChanged) return null;
  return (
    <p data-slot="document-changed" role="status" className="m-0">
      The document changed since this run started (now version{" "}
      <span className="mono">{run.currentVersion}</span>). This run is pinned to version{" "}
      <span className="mono">{run.version}</span> and keeps the steps it was started with; a new run
      uses the new version.
    </p>
  );
}

/** ADR-0131: what the run's one approval says while it is live, and why it ended when it did. */
function ApprovalNote({
  run,
  busy,
  onRunApproved,
}: {
  run: RunbookRunView;
  busy: boolean;
  onRunApproved: () => void;
}) {
  const a = run.approval;
  if (!a) return null;
  if (a.state === "ended") {
    return (
      <p data-slot="approval-ended" role="status" className="m-0">
        {a.endedReason}
      </p>
    );
  }
  if (a.state !== "live") return null;
  return (
    <div data-slot="approval-live" className="space-y-2">
      <p className="m-0">
        You approved the {a.covers.length} commands at {clockTime(a.at)}. They run when their step
        is reached.
      </p>
      {run.nextStep !== null ? (
        <Button type="button" size="sm" disabled={busy} onClick={onRunApproved}>
          Run the approved commands
        </Button>
      ) : null}
    </div>
  );
}

export function RunBand({
  run,
  selected,
  total,
  busy,
  onStartAnother,
  skipped,
  onRunApproved,
}: {
  run: RunbookRunView;
  /** True when the page was opened on this run; false when it is shown only because it is open. */
  selected: boolean;
  total: number;
  busy: boolean;
  onStartAnother: () => void;
  skipped: readonly string[];
  /** The operator's press that runs the commands the run's approval covers (ADR-0131). */
  onRunApproved: () => void;
}) {
  if (run.state === "finished") {
    const took =
      run.finishedAt !== null
        ? Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000))
        : null;
    return (
      <div data-slot="run-band" className={`${band} border-l-ic-ok`}>
        <p className="m-0 font-medium">Run finished. {progressText(run)}.</p>
        <p className="m-0 text-fg-muted">
          Started {formatTime(run.startedAt)}
          {took !== null ? ` · took ${formatDuration(took)}` : ""}
        </p>
        {skipped.length > 0 ? (
          <p className="m-0 text-fg-muted">Skipped: {skipped.join(", ")}</p>
        ) : null}
        <ChangedNote run={run} />
        <div className="pt-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onStartAnother}
          >
            Start another run
          </Button>
        </div>
      </div>
    );
  }
  const at = waitingIndex(run);
  return (
    <div data-slot="run-band" className={`${band} border-l-ic-accent`}>
      <p className="m-0 font-medium">
        {at === null ? "This run is open" : `Step ${at + 1} of ${total} is waiting for you`}
      </p>
      <p className="m-0 text-fg-muted">
        Started {formatTime(run.startedAt)} · steps that only read ran on their own
      </p>
      <ApprovalNote run={run} busy={busy} onRunApproved={onRunApproved} />
      <ChangedNote run={run} />
      {selected ? null : (
        <div className="pt-1">
          <Link
            to={runbookPath(run.runbookId, run.id)}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            Continue
          </Link>
        </div>
      )}
    </div>
  );
}
