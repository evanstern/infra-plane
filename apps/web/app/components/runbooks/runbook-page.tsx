// The runbook page (spec 118 D8): the document with each runnable step as a step row (spec 039
// tool row), the open run's controls, and the run history. The run is a record; the page only
// asks the API to run a step, and a step that writes shows its preview first.
import type {
  RunbookCellView,
  RunbookRunView,
  RunbookStepPreview,
  RunbookStepView,
  RunbookView,
} from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { ToolRow, type ToolStep } from "@infra-plane/ui/components/ds/tool-steps";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { formatJson } from "@infra-plane/ui/lib/format-json";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { formatTime } from "~/lib/api";
import {
  getRunbookRun,
  getRunbookRuns,
  openRunOf,
  pillStateOf,
  planPathOf,
  progressText,
  runbookPath,
  skipRunbookStep,
  startRunbookRun,
  stepRunbookRun,
} from "~/lib/runbooks";
import { Prose } from "./prose";
import { RunDialog } from "./run-dialog";

const POLL_MS = 2000;

const toToolStep = (s: RunbookStepView): ToolStep => ({
  callId: `runbook-step-${s.index}`,
  operation: s.tool ?? "",
  arguments: s.input,
  state: s.state === "failed" ? "failed" : s.state === "running" ? "running" : "succeeded",
  durationMs:
    s.startedAt && s.finishedAt ? Date.parse(s.finishedAt) - Date.parse(s.startedAt) : null,
  summary: s.state === "failed" ? (s.errorMessage ?? s.errorCode) : s.summary,
  handle: null,
  ...(s.raw ? { rawResult: s.rawTruncated ? `${s.raw}\n[cut: the result is longer]` : s.raw } : {}),
});

export function RunbookPage({
  runbook,
  runs: initialRuns,
  selectedRunId,
}: {
  runbook: RunbookView;
  runs: RunbookRunView[];
  selectedRunId: string | null;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [runs, setRuns] = useState(initialRuns);
  const [selected, setSelected] = useState<string | null>(
    selectedRunId ?? openRunOf(initialRuns)?.id ?? null,
  );
  const [preview, setPreview] = useState<{ step: number; value: RunbookStepPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState(false);
  const [skipping, setSkipping] = useState<{ step: number; reason: string } | null>(null);

  useEffect(() => {
    setRuns(initialRuns);
    setSelected(selectedRunId ?? openRunOf(initialRuns)?.id ?? null);
    setPreview(null);
  }, [initialRuns, selectedRunId]);

  const run = runs.find((r) => r.id === selected) ?? null;
  const replace = useCallback((next: RunbookRunView) => {
    setRuns((all) =>
      all.some((r) => r.id === next.id)
        ? all.map((r) => (r.id === next.id ? next : r))
        : [next, ...all],
    );
  }, []);

  // A step waiting on its plan settles when the plan is decided: poll the run until it does.
  const waiting = run?.steps.some((s) => s.state === "waiting-plan" || s.state === "running");
  useEffect(() => {
    if (!run || !waiting) return;
    const id = setInterval(() => {
      void getRunbookRun(run.id).then(replace, () => undefined);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [run, waiting, replace]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  };

  const runStep = (body: { toNextWrite?: boolean; confirm?: boolean; step?: number }) =>
    run &&
    act(async () => {
      const out = await stepRunbookRun(run.id, body, csrf);
      replace(out.run);
      setPreview(
        out.preview ? { step: out.run.nextStep ?? body.step ?? 0, value: out.preview } : null,
      );
    });

  const skip = () =>
    run &&
    skipping &&
    act(async () => {
      replace(await skipRunbookStep(run.id, skipping, csrf));
      setSkipping(null);
      setPreview(null);
    });

  const refreshRuns = async () => setRuns(await getRunbookRuns(runbook.id));
  const entity = null;

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <Link to="/agents" className="text-sm text-fg-accent underline-offset-2 hover:underline">
          Automation
        </Link>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{runbook.title}</h1>
          {runbook.runnableSteps > 0 ? (
            <Button type="button" onClick={() => setDialog(true)}>
              Run
            </Button>
          ) : null}
        </div>
        <p className="text-sm text-fg-muted">
          <span className="mono">{runbook.source}</span> ·{" "}
          <span className="mono">{runbook.locator}</span> · version{" "}
          <span className="mono">{runbook.version}</span> · {runbook.runnableSteps} runnable step
          {runbook.runnableSteps === 1 ? "" : "s"}
          {runbook.invalidSteps > 0 ? `, ${runbook.invalidSteps} that cannot run` : ""}
        </p>
        {runbook.truncated ? (
          <p className="text-sm text-fg-muted">The document is long; its end is not shown.</p>
        ) : null}
        {runbook.paramsError ? (
          <p role="alert" className="text-sm text-destructive">
            {runbook.paramsError}
          </p>
        ) : null}
      </div>

      {run ? (
        <RunBanner
          run={run}
          busy={busy}
          onRunNext={() => void runStep({})}
          onRunReads={() => void runStep({ toNextWrite: true })}
        />
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="space-y-4" data-slot="runbook-body">
        {runbook.segments.map((seg, i) =>
          seg.kind === "prose" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the document's blocks never reorder
            <Prose key={`p-${i}`} text={seg.text} />
          ) : (
            <StepRow
              key={`c-${seg.cell.index}`}
              cell={seg.cell}
              hostCommands={runbook.hostCommands}
              run={run}
              step={run?.steps.find((s) => s.index === seg.cell.index) ?? null}
              preview={preview?.step === seg.cell.index ? preview.value : null}
              busy={busy}
              skipping={skipping?.step === seg.cell.index ? skipping.reason : null}
              onRun={() => void runStep({ step: seg.cell.index })}
              onConfirm={() => void runStep({ step: seg.cell.index, confirm: true })}
              onCancelPreview={() => setPreview(null)}
              onSkipStart={() => setSkipping({ step: seg.cell.index, reason: "" })}
              onSkipReason={(reason) => setSkipping({ step: seg.cell.index, reason })}
              onSkipCancel={() => setSkipping(null)}
              onSkip={() => void skip()}
            />
          ),
        )}
      </div>

      <section aria-labelledby="run-history" className="space-y-2">
        <h2 id="run-history" className="text-lg font-semibold">
          Runs
        </h2>
        {runs.length === 0 ? (
          <p className="text-sm text-fg-muted">This runbook has not been run yet.</p>
        ) : (
          <ul aria-label="Run history" className="divide-y rounded-md border">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <StatusBadge
                  family="Step"
                  state={r.state === "finished" ? "succeeded" : "running"}
                />
                <Link
                  to={runbookPath(r.runbookId, r.id)}
                  aria-current={r.id === selected ? "true" : undefined}
                  className="text-fg-accent underline-offset-2 hover:underline"
                >
                  {formatTime(r.startedAt)}
                </Link>
                <span className="text-fg-muted">{progressText(r)}</span>
                <span className="mono text-fg-muted">version {r.version}</span>
                {r.params.entity ? <span className="mono">{r.params.entity}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <RunDialog
        open={dialog}
        onOpenChange={setDialog}
        title={runbook.title}
        params={runbook.params}
        entity={entity}
        onStart={async (params) => {
          const started = await startRunbookRun({ runbookId: runbook.id, params }, csrf);
          setDialog(false);
          await refreshRuns();
          navigate(runbookPath(runbook.id, started.id));
        }}
      />
    </section>
  );
}

function RunBanner({
  run,
  busy,
  onRunNext,
  onRunReads,
}: {
  run: RunbookRunView;
  busy: boolean;
  onRunNext: () => void;
  onRunReads: () => void;
}) {
  return (
    <div data-slot="run-banner" className="space-y-2 rounded-md border bg-bg-sunken p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge family="Step" state={run.state === "finished" ? "succeeded" : "running"} />
        <span className="font-medium">
          {run.state === "finished" ? "Run finished" : "Run open"}
        </span>
        <span className="text-fg-muted">{progressText(run)}</span>
        <span className="text-fg-muted">started {formatTime(run.startedAt)}</span>
        <span className="mono text-fg-muted">pinned to version {run.version}</span>
        {run.params.entity ? <span className="mono">{run.params.entity}</span> : null}
      </div>
      {run.documentChanged ? (
        <p data-slot="document-changed" role="status">
          The document changed since this run started (now version{" "}
          <span className="mono">{run.currentVersion}</span>). This run keeps the steps it was
          started with; a new run uses the new version.
        </p>
      ) : null}
      {run.state === "open" && run.nextStep !== null ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy} onClick={onRunNext}>
            Run step {run.nextStep + 1}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onRunReads}>
            Run to next write
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function StepRow({
  cell,
  hostCommands,
  run,
  step,
  preview,
  busy,
  skipping,
  onRun,
  onConfirm,
  onCancelPreview,
  onSkipStart,
  onSkipReason,
  onSkipCancel,
  onSkip,
}: {
  cell: RunbookCellView;
  hostCommands: "on" | "off";
  run: RunbookRunView | null;
  step: RunbookStepView | null;
  preview: RunbookStepPreview | null;
  busy: boolean;
  skipping: string | null;
  onRun: () => void;
  onConfirm: () => void;
  onCancelPreview: () => void;
  onSkipStart: () => void;
  onSkipReason: (reason: string) => void;
  onSkipCancel: () => void;
  onSkip: () => void;
}) {
  const isCommand = cell.kind === "command";
  const label =
    cell.title ??
    cell.tool ??
    (isCommand ? `Run a command on ${cell.host ?? "a host"}` : `Step ${cell.index + 1}`);
  const commandText =
    typeof (step?.input ?? cell.input)?.command === "string"
      ? String((step?.input ?? cell.input)?.command)
      : "";
  const host = step?.host ?? cell.host;
  const state = step ? pillStateOf(step) : null;
  const isNext = run?.state === "open" && run.nextStep === cell.index;
  const canSkip =
    step && !["succeeded", "skipped", "running"].includes(step.state) && run?.state === "open";
  return (
    <div
      data-slot="runbook-step"
      data-state={step?.state ?? (cell.valid ? "unrun" : "invalid")}
      className="space-y-2 rounded-md border p-3"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-fg-muted tabular-nums">Step {cell.index + 1}</span>
        <span className="font-medium">{label}</span>
        {state ? <StatusBadge family="Step" state={state} /> : null}
        {cell.effect && cell.effect !== "read" ? (
          <span className="rounded-sm border px-1.5 text-xs text-fg-muted">
            {isCommand
              ? "runs a command, after a plan"
              : cell.effect === "change"
                ? "proposes a plan"
                : "writes a record"}
          </span>
        ) : null}
      </div>

      {!cell.valid ? (
        <p data-slot="invalid-step" className="text-sm text-destructive">
          This step cannot run: {cell.reason}
        </p>
      ) : isCommand ? (
        <div className="space-y-2">
          <p className="m-0 text-sm text-fg-muted">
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
          <pre
            data-slot="command-text"
            className="mono m-0 overflow-x-auto whitespace-pre-wrap rounded-md border bg-bg-sunken p-2 text-xs"
          >
            {commandText}
          </pre>
          {hostCommands === "off" && !step ? (
            <p data-slot="host-commands-off" role="status" className="text-sm text-fg-muted">
              Host commands are off, so this step cannot run (set IP_RUNBOOK_COMMANDS).
            </p>
          ) : null}
          {step?.blocked ? (
            <p data-slot="command-blocked" role="status" className="text-sm text-destructive">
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
          {step && step.state === "failed" && step.exitCode === null ? (
            <p data-slot="command-error" role="alert" className="text-sm text-destructive">
              {step.errorMessage ?? step.errorCode}
            </p>
          ) : null}
          {step && step.exitCode !== null ? <CommandOutput step={step} /> : null}
        </div>
      ) : step && step.state !== "pending" && step.state !== "skipped" ? (
        <div className="rounded-md border">
          <ToolRow
            n={cell.index + 1}
            step={toToolStep(step)}
            {...(step.startedAt ? { at: step.startedAt } : {})}
          />
        </div>
      ) : (
        <p
          className="mono m-0 truncate text-sm text-fg-muted"
          title={formatJson(step?.input ?? cell.input)}
        >
          {cell.tool} {JSON.stringify(step?.input ?? cell.input)}
        </p>
      )}

      {step?.state === "waiting-plan" && step.planId ? (
        <p data-slot="waiting-plan" className="text-sm">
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
        <p className="text-sm text-fg-muted">Skipped: {step.skipReason}</p>
      ) : null}

      {preview ? (
        <div
          data-slot="step-preview"
          className="space-y-2 rounded-md border bg-bg-sunken p-3 text-sm"
        >
          <p className="font-medium">{preview.summary}</p>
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
                <dd>
                  <pre className="mono m-0 overflow-x-auto whitespace-pre-wrap rounded-md border bg-bg p-2 text-xs">
                    {preview.command.text}
                  </pre>
                </dd>
              </div>
            </dl>
          ) : null}
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={onConfirm}>
              {preview.effect === "change" ? "Confirm and propose the plan" : "Confirm"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onCancelPreview}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {run?.state === "open" && step && cell.valid ? (
        <div className="flex flex-wrap items-center gap-2">
          {isNext ? (
            <Button type="button" size="sm" disabled={busy} onClick={onRun}>
              {step.state === "failed" ? "Retry step" : "Run step"}
            </Button>
          ) : null}
          {canSkip && skipping === null ? (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onSkipStart}>
              Skip step
            </Button>
          ) : null}
          {skipping !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Reason for skipping"
                className="w-64"
                value={skipping}
                onChange={(e) => onSkipReason(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                disabled={busy || skipping.trim() === ""}
                onClick={onSkip}
              >
                Skip with this reason
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={onSkipCancel}>
                Cancel
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A command step's recorded result: the exit code, the time it took, and each stream (spec 119 D7). */
function CommandOutput({ step }: { step: RunbookStepView }) {
  return (
    <div data-slot="command-output" className="space-y-2 text-sm">
      <p className="m-0">
        <span data-slot="exit-code" className="mono">
          exit code {step.exitCode}
        </span>
        {step.durationMs !== null ? (
          <span className="text-fg-muted"> · {step.durationMs} ms</span>
        ) : null}
        {step.outputTruncated ? (
          <span className="text-fg-muted"> · output cut at 50,000 characters</span>
        ) : null}
      </p>
      <OutputPanel label="Standard output" slot="stdout" text={step.stdout} />
      <OutputPanel label="Standard error" slot="stderr" text={step.stderr} />
    </div>
  );
}

function OutputPanel({ label, slot, text }: { label: string; slot: string; text: string | null }) {
  return (
    <div data-slot={`output-${slot}`}>
      <p className="m-0 text-xs text-fg-muted">{label}</p>
      <pre className="mono m-0 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border bg-bg-sunken p-2 text-xs">
        {text && text !== "" ? text : "(empty)"}
      </pre>
    </div>
  );
}
