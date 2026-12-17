// One step of the runbook, as one line that opens in place (spec 152). The line is the number, a
// state mark, the step in words, and on the right its result or what it needs. The body holds the
// note, the command text, the step's own controls (the existing preview, confirm and skip flow)
// and, for a step that ran, its output behind an "Output" disclosure.
import type {
  PlanDetailView,
  RunbookCellView,
  RunbookRunView,
  RunbookStepPreview,
  RunbookStepView,
} from "@infra-plane/contracts";
import { StateIcon } from "@infra-plane/ui/components/ds/icons";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { findState } from "@infra-plane/ui/lib/states";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { formatTime } from "~/lib/api";
import { isWriteCell, pillStateOf, planPathOf, prettyOutput, stepSeconds } from "~/lib/runbooks";
import { StepPlan } from "./runbook-step-plan";

const HUE_CLASS: Record<string, string> = {
  ok: "text-ic-ok",
  danger: "text-ic-danger",
  action: "text-ic-accent",
};

function StepMark({ state }: { state: string }) {
  const entry = findState("Step", state) ?? findState("Step", "unknown");
  if (!entry) return null;
  return (
    <span
      role="img"
      aria-label={entry.label}
      className={`inline-flex flex-none ${HUE_CLASS[entry.hue] ?? "text-ic-neutral"}`}
    >
      <StateIcon icon={entry.icon} className="size-4" />
    </span>
  );
}

/** A disclosure: a button with `aria-expanded` that shows its body in place. */
function Disclosure({
  open,
  onToggle,
  label,
  meta,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div data-slot="disclosure">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex w-full items-center gap-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 flex-none text-ic-neutral ${open ? "" : "-rotate-90"}`}
        />
        <span className="font-medium">{label}</span>
        {meta ? <span className="text-fg-muted">{meta}</span> : null}
      </button>
      {open ? (
        <div id={id} className="mt-2">
          {children}
        </div>
      ) : null}
    </div>
  );
}

const pre =
  "mono m-0 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border bg-bg-sunken p-2 text-xs [overflow-wrap:anywhere]";

export interface StepRowProps {
  cell: RunbookCellView;
  hostCommands: "on" | "off";
  run: RunbookRunView | null;
  step: RunbookStepView | null;
  /** True for the step the run waits on: it opens by default and holds the step's button. */
  waiting: boolean;
  /** True for the step that just ran: its output stays open. */
  justRan: boolean;
  preview: RunbookStepPreview | null;
  /** The step's plan once it has one (spec 153). */
  plan: PlanDetailView | null;
  /** The proposed plan is not the one the preview showed. */
  differs: boolean;
  refusal: string | null;
  /** Why the preview could not be fetched, if it could not. */
  previewError: string | null;
  nowMs: number;
  onApproveAndRun: () => void;
  onApproveOnly: () => void;
  onRunNow: () => void;
  busy: boolean;
  skipping: string | null;
  onRun: () => void;
  onConfirm: () => void;
  onCancelPreview: () => void;
  onSkipStart: () => void;
  onSkipReason: (reason: string) => void;
  onSkipCancel: () => void;
  onSkip: () => void;
  /** The run's approval covers this command: it runs on the operator's press of the band (ADR-0131). */
  covered?: boolean;
}

export function StepRow(props: StepRowProps) {
  const { cell, hostCommands, run, step, waiting, justRan, preview, busy, skipping, plan } = props;
  const isCommand = cell.kind === "command";
  const label =
    cell.title ??
    cell.tool ??
    (isCommand ? `Run a command on ${cell.host ?? "a host"}` : `Step ${cell.index + 1}`);
  const state = step ? pillStateOf(step) : cell.valid ? "pending" : "skipped";
  const writes = isWriteCell({
    kind: step?.kind ?? cell.kind,
    effect: step?.effect ?? cell.effect,
  });
  const done = step?.state === "succeeded";
  const bodyId = useId();

  const [open, setOpen] = useState(waiting || justRan);
  const [outputOpen, setOutputOpen] = useState(justRan);
  useEffect(() => {
    if (waiting || justRan) setOpen(true);
  }, [waiting, justRan]);
  useEffect(() => {
    if (justRan) setOutputOpen(true);
  }, [justRan]);

  const seconds = stepSeconds(step?.durationMs ?? timeBetween(step));
  const right = !cell.valid
    ? "cannot run"
    : done
      ? [isCommand ? `exit code ${step?.exitCode ?? 0}` : "done", seconds]
          .filter(Boolean)
          .join(" · ")
      : step?.state === "failed"
        ? "failed"
        : step?.state === "waiting-plan"
          ? "waiting for the plan"
          : step?.state === "skipped"
            ? "skipped"
            : writes
              ? "needs your approval"
              : "reads";

  const effectNote = !cell.valid
    ? null
    : isCommand
      ? "Runs a command on a host, after a plan you approve."
      : cell.effect === "change"
        ? "Proposes a plan. Nothing changes until the plan is approved and applied."
        : cell.effect === "record"
          ? "Writes a record."
          : "Reads. Nothing changes.";

  const input = step?.input ?? cell.input;
  const commandText = typeof input?.command === "string" ? input.command : "";
  const canSkip =
    step && !["succeeded", "skipped", "running"].includes(step.state) && run?.state === "open";
  // Spec 153: a step that writes shows its plan in place. A record write has no plan to approve, so
  // it keeps the plain Confirm preview.
  const planPreview = preview && (preview.command !== null || preview.effect === "change");
  const planShown =
    cell.valid &&
    run?.state === "open" &&
    ((planPreview && step?.state === "pending") ||
      (step?.state === "waiting-plan" && step.planId !== null && plan !== null));
  const covered = props.covered === true && step?.state === "pending";
  const loadingPlan =
    !covered &&
    cell.valid &&
    waiting &&
    writes &&
    step?.state === "pending" &&
    preview === null &&
    !props.previewError;
  const skipControl =
    canSkip && skipping === null ? (
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={props.onSkipStart}>
        Skip this step
      </Button>
    ) : null;
  const buttonLabel =
    step?.state === "failed" ? "Retry this step" : writes ? "Review this step" : "Run this step";

  return (
    <li
      data-slot="runbook-step"
      data-state={step?.state ?? (cell.valid ? "unrun" : "invalid")}
      className="rounded-md border"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md p-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="mono w-5 flex-none text-fg-muted">{cell.index + 1}</span>
        <StepMark state={state} />
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{label}</span>
        <span className="text-fg-muted">{right}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 flex-none text-ic-neutral ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open ? (
        <div id={bodyId} className="space-y-3 border-t px-3 py-3 text-sm">
          {!cell.valid ? (
            <p data-slot="invalid-step" className="m-0 text-destructive">
              This step cannot run: {cell.reason}
            </p>
          ) : (
            <>
              {effectNote && !planShown ? <p className="m-0 text-fg-muted">{effectNote}</p> : null}
              {isCommand ? (
                <CommandBody
                  cell={cell}
                  step={step}
                  hostCommands={hostCommands}
                  commandText={planShown ? "" : commandText}
                  hideHost={planShown}
                />
              ) : input ? (
                <div className="space-y-1 text-fg-muted">
                  <p className="m-0">
                    <span className="mono">{cell.tool}</span>
                  </p>
                  <pre className={pre}>{JSON.stringify(input, null, 2)}</pre>
                </div>
              ) : null}
            </>
          )}

          {covered ? (
            <p data-slot="covered-note" className="m-0 text-fg-muted">
              Approved with the run. It runs when you press Run the approved commands.
            </p>
          ) : null}
          {step?.approvedWithRun ? (
            <p data-slot="approved-with-run" className="m-0 text-xs text-fg-muted">
              Approved with the run ({formatTime(step.approvedWithRun)})
              {step.planId ? (
                <>
                  {" · "}
                  <Link
                    to={planPathOf(step.planId)}
                    className="text-fg-accent underline-offset-2 hover:underline"
                  >
                    Its plan
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          {step?.state === "failed" && (step.exitCode === null || !isCommand) ? (
            <p data-slot="command-error" role="alert" className="m-0 text-destructive">
              {step.errorMessage ?? step.errorCode}
            </p>
          ) : null}
          {step?.state === "waiting-plan" && step.planId && !planShown ? (
            <p data-slot="waiting-plan" className="m-0">
              Waiting for the plan ({step.planState ?? "pending"}).{" "}
              <Link
                to={planPathOf(step.planId)}
                className="text-fg-accent underline-offset-2 hover:underline"
              >
                Open the plan to approve it
              </Link>
              . This step finishes when the plan is applied.
            </p>
          ) : null}
          {step?.state === "skipped" && step.skipReason ? (
            <p className="m-0 text-fg-muted">Skipped: {step.skipReason}</p>
          ) : null}
          {step && (done || step.exitCode !== null) ? (
            <StepOutput
              step={step}
              isCommand={isCommand}
              open={outputOpen}
              onToggle={() => setOutputOpen((o) => !o)}
            />
          ) : null}

          {planShown && step ? (
            <StepPlan
              step={step}
              preview={step.state === "pending" ? preview : null}
              plan={plan}
              differs={props.differs}
              refusal={props.refusal}
              busy={busy}
              nowMs={props.nowMs}
              canAct={waiting && run?.state === "open"}
              onApproveAndRun={props.onApproveAndRun}
              onApproveOnly={props.onApproveOnly}
              onRunNow={props.onRunNow}
              skip={skipping === null ? skipControl : null}
            />
          ) : null}
          {loadingPlan ? (
            <p data-slot="plan-loading" className="m-0 text-fg-muted">
              Getting the plan…
            </p>
          ) : null}
          {props.previewError && waiting && step?.state === "pending" ? (
            <p data-slot="preview-error" role="alert" className="m-0 text-destructive">
              {props.previewError}
            </p>
          ) : null}
          {preview && !planPreview ? <Preview {...props} preview={preview} /> : null}

          {run?.state === "open" && step && cell.valid ? (
            <div className="flex flex-wrap items-center gap-2">
              {waiting &&
              !covered &&
              step.state !== "waiting-plan" &&
              preview === null &&
              (!writes || step.state === "failed" || props.previewError) ? (
                <Button type="button" size="sm" disabled={busy} onClick={props.onRun}>
                  {buttonLabel}
                </Button>
              ) : null}
              {!planShown ? skipControl : null}
              {skipping !== null ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="Reason for skipping"
                    className="w-64"
                    value={skipping}
                    onChange={(e) => props.onSkipReason(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || skipping.trim() === ""}
                    onClick={props.onSkip}
                  >
                    Skip with this reason
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={props.onSkipCancel}>
                    Cancel
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function timeBetween(step: RunbookStepView | null): number | null {
  if (!step?.startedAt || !step.finishedAt) return null;
  const ms = Date.parse(step.finishedAt) - Date.parse(step.startedAt);
  return Number.isFinite(ms) ? ms : null;
}

function CommandBody({
  cell,
  step,
  hostCommands,
  commandText,
  hideHost = false,
}: {
  cell: RunbookCellView;
  step: RunbookStepView | null;
  hostCommands: "on" | "off";
  commandText: string;
  hideHost?: boolean;
}) {
  const host = step?.host ?? cell.host;
  return (
    <div className="space-y-2">
      {hideHost ? null : (
        <p className="m-0 text-fg-muted">
          on{" "}
          <span data-slot="command-host" className="mono">
            {host}
          </span>
          {step?.account ? (
            <>
              {" "}
              as <span className="mono">{step.account}</span>
            </>
          ) : null}
          {cell.timeoutSec !== null ? <> · timeout {cell.timeoutSec} s</> : null}
        </p>
      )}
      {commandText ? (
        <pre data-slot="command-text" className={pre}>
          {commandText}
        </pre>
      ) : null}
      {hostCommands === "off" && !step ? (
        <p data-slot="host-commands-off" role="status" className="m-0 text-fg-muted">
          Host commands are off, so this step cannot run (set IP_RUNBOOK_COMMANDS).
        </p>
      ) : null}
      {step?.blocked ? (
        <p data-slot="command-blocked" role="status" className="m-0 text-destructive">
          {step.blocked.includes("Settings") ? (
            <>
              No runbook account on this host, set it up in{" "}
              <Link to="/settings" className="underline underline-offset-2">
                Settings › Host access
              </Link>
              .
            </>
          ) : (
            step.blocked
          )}
        </p>
      ) : null}
    </div>
  );
}

/** What a finished step recorded: the result line, and the output behind a disclosure. */
function StepOutput({
  step,
  isCommand,
  open,
  onToggle,
}: {
  step: RunbookStepView;
  isCommand: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const seconds = stepSeconds(step.durationMs ?? timeBetween(step));
  if (isCommand && step.exitCode !== null) {
    return (
      <Disclosure
        open={open}
        onToggle={onToggle}
        label="Output"
        meta={
          <>
            <span data-slot="exit-code" className="mono">
              exit code {step.exitCode}
            </span>
            {seconds ? ` · ${seconds}` : ""}
            {step.outputTruncated ? " · output cut at 50,000 characters" : ""}
          </>
        }
      >
        <div data-slot="command-output" className="space-y-2">
          <OutputPanel label="Standard output" slot="stdout" text={step.stdout} />
          <OutputPanel label="Standard error" slot="stderr" text={step.stderr} />
        </div>
      </Disclosure>
    );
  }
  return (
    <div className="space-y-2">
      {step.summary ? <p className="m-0">{step.summary}</p> : null}
      {step.raw ? (
        <Disclosure open={open} onToggle={onToggle} label="Output" meta={seconds}>
          <pre className={pre}>
            {prettyOutput(step.raw)}
            {step.rawTruncated ? "\n[cut: the result is longer]" : ""}
          </pre>
        </Disclosure>
      ) : null}
    </div>
  );
}

function OutputPanel({ label, slot, text }: { label: string; slot: string; text: string | null }) {
  return (
    <div data-slot={`output-${slot}`}>
      <p className="m-0 text-xs text-fg-muted">{label}</p>
      <pre className={pre}>{text && text !== "" ? text : "(empty)"}</pre>
    </div>
  );
}

function Preview({
  preview,
  busy,
  onConfirm,
  onCancelPreview,
}: StepRowProps & { preview: RunbookStepPreview }) {
  return (
    <div data-slot="step-preview" className="space-y-2 rounded-md border bg-bg-sunken p-3">
      <p className="m-0 font-medium">{preview.summary}</p>
      {preview.command ? (
        <dl data-slot="command-preview" className="m-0 space-y-1">
          <div>
            <dt className="inline text-fg-muted">Host: </dt>
            <dd className="mono inline">{preview.command.host}</dd>
          </div>
          <div>
            <dt className="inline text-fg-muted">Account: </dt>
            <dd className="mono inline">{preview.command.account}</dd>
          </div>
          <div>
            <dt className="inline text-fg-muted">Timeout: </dt>
            <dd className="inline">{preview.command.timeoutSec} s</dd>
          </div>
          <div>
            <dt className="text-fg-muted">Exact command:</dt>
            <dd className="m-0">
              <pre className={pre}>{preview.command.text}</pre>
            </dd>
          </div>
        </dl>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={onConfirm}>
          {preview.effect === "change" ? "Confirm and propose the plan" : "Confirm"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancelPreview}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
