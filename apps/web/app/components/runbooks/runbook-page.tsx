// The runbook page (spec 152, building on spec 118 D8): a brief, one main button or band, then
// tabs. Steps read one line each and only a step opens in place. The reads run on their own up to
// the next command; a step that writes shows its preview first, as before. The run is a record;
// the page only asks the API to run a step.
import type {
  RunbookCellView,
  RunbookRunView,
  RunbookStepPreview,
  RunbookStepView,
  RunbookView,
} from "@infra-plane/contracts";
import { StateIcon } from "@infra-plane/ui/components/ds/icons";
import { SectionTabs } from "@infra-plane/ui/components/ds/section-tabs";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { formatTime } from "~/lib/api";
import {
  briefLine,
  getRunbookRun,
  getRunbookRuns,
  openRunOf,
  proseBlocks,
  runbookPath,
  runLine,
  skipRunbookStep,
  startRunbookRun,
  stepRunbookRun,
  waitingIndex,
} from "~/lib/runbooks";
import { OpenRunDialog } from "./open-run-dialog";
import { Prose } from "./prose";
import { RunDialog } from "./run-dialog";
import { RunBand, StartBlock } from "./runbook-bands";
import { StepRow } from "./runbook-step-row";

const POLL_MS = 2000;

const stepLabel = (cell: RunbookCellView | undefined, step: RunbookStepView): string =>
  cell?.title ?? cell?.tool ?? `Step ${step.index + 1}`;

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
  const [guard, setGuard] = useState<RunbookRunView | null>(null);
  const [skipping, setSkipping] = useState<{ step: number; reason: string } | null>(null);
  const [justRan, setJustRan] = useState<number | null>(null);
  const [tab, setTab] = useState("steps");

  useEffect(() => {
    setRuns(initialRuns);
    setSelected(selectedRunId ?? openRunOf(initialRuns)?.id ?? null);
    setPreview(null);
  }, [initialRuns, selectedRunId]);

  const cells = runbook.segments.flatMap((s) => (s.kind === "cell" ? [s.cell] : []));
  const run = runs.find((r) => r.id === selected) ?? null;
  const runRef = useRef(run);
  runRef.current = run;

  /** Store a run, and note the step that just finished so its output stays open. */
  const replace = useCallback((next: RunbookRunView) => {
    const before = runRef.current?.id === next.id ? runRef.current : null;
    const newlyDone = next.steps.filter(
      (s) => s.state === "succeeded" && before?.steps[s.index]?.state !== "succeeded",
    );
    if (newlyDone.length > 0)
      setJustRan((newlyDone[newlyDone.length - 1] as RunbookStepView).index);
    setRuns((all) =>
      all.some((r) => r.id === next.id)
        ? all.map((r) => (r.id === next.id ? next : r))
        : [next, ...all],
    );
  }, []);

  /** Reads run on their own: when the next step only reads, ask the API to run on to the next write. */
  const readsOn = useCallback(
    async (r: RunbookRunView): Promise<RunbookRunView> => {
      const next = r.state === "open" && r.nextStep !== null ? r.steps[r.nextStep] : undefined;
      if (next?.state !== "pending" || next.kind === "command") return r;
      if (next.effect === "record" || next.effect === "change") return r;
      return (await stepRunbookRun(r.id, { toNextWrite: true }, csrf)).run;
    },
    [csrf],
  );

  // A step waiting on its plan settles when the plan is decided: poll the run until it does, and
  // when the step succeeds, run the reads that follow.
  const waiting = run?.steps.some((s) => s.state === "waiting-plan" || s.state === "running");
  useEffect(() => {
    if (!run || !waiting) return;
    const id = setInterval(() => {
      void getRunbookRun(run.id)
        .then(async (next) => {
          const before = runRef.current;
          const settled = next.steps.some(
            (s) => s.state === "succeeded" && before?.steps[s.index]?.state === "waiting-plan",
          );
          replace(next);
          if (settled) replace(await readsOn(next));
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [run, waiting, replace, readsOn]);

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
      if (!out.preview) replace(await readsOn(out.run));
    });

  const skip = () =>
    run &&
    skipping &&
    act(async () => {
      replace(await skipRunbookStep(run.id, skipping, csrf));
      setSkipping(null);
      setPreview(null);
    });

  const refreshRuns = async () => {
    const fresh = await getRunbookRuns(runbook.id);
    setRuns(fresh);
    return fresh;
  };

  // Start: the guard first (P7), then the parameters dialog when the runbook has any.
  const begin = async (params: Record<string, string>) => {
    const started = await startRunbookRun({ runbookId: runbook.id, params }, csrf);
    await readsOn(started).catch(() => undefined);
    setDialog(false);
    setGuard(null);
    await refreshRuns();
    navigate(runbookPath(runbook.id, started.id));
  };
  const startNew = () => {
    setGuard(null);
    if (runbook.params.length > 0) setDialog(true);
    else void act(() => begin({}));
  };
  const press = () =>
    act(async () => {
      const open = openRunOf(await refreshRuns());
      if (open) setGuard(open);
      else startNew();
    });

  const entity =
    run?.params.entity ?? runbook.params.find((p) => p.name === "entity")?.default ?? null;
  const counts = briefLine(cells);
  const intro =
    runbook.segments
      .flatMap((s) => (s.kind === "prose" ? proseBlocks(s.text) : []))
      .find((b) => b.kind === "paragraph")?.text ?? null;
  const waitAt = run ? waitingIndex(run) : null;
  const openElsewhere = guard ? waitingIndex(guard) : null;
  const skippedNames = run
    ? run.steps
        .filter((s) => s.state === "skipped" && !s.invalid)
        .map((s) =>
          stepLabel(
            cells.find((c) => c.index === s.index),
            s,
          ),
        )
    : [];
  const lastRun = runs[0] ?? null;

  const stepList = (
    <ol aria-label="Steps" className="m-0 list-none space-y-2 p-0">
      {cells.map((cell) => (
        <StepRow
          key={`c-${cell.index}`}
          cell={cell}
          hostCommands={runbook.hostCommands}
          run={run}
          step={run?.steps.find((s) => s.index === cell.index) ?? null}
          waiting={waitAt === cell.index}
          justRan={justRan === cell.index}
          preview={preview?.step === cell.index ? preview.value : null}
          busy={busy}
          skipping={skipping?.step === cell.index ? skipping.reason : null}
          onRun={() => void runStep({ step: cell.index })}
          onConfirm={() => void runStep({ step: cell.index, confirm: true })}
          onCancelPreview={() => setPreview(null)}
          onSkipStart={() => setSkipping({ step: cell.index, reason: "" })}
          onSkipReason={(reason) => setSkipping({ step: cell.index, reason })}
          onSkipCancel={() => setSkipping(null)}
          onSkip={() => void skip()}
        />
      ))}
    </ol>
  );

  const about = (
    <div className="space-y-4">
      {runbook.segments.map((seg, i) =>
        seg.kind === "prose" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the document's blocks never reorder
          <Prose key={`p-${i}`} text={seg.text} />
        ) : null,
      )}
      <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-fg-muted">Source</dt>
        <dd className="m-0 mono">{runbook.source}</dd>
        <dt className="text-fg-muted">Locator</dt>
        <dd className="m-0 mono [overflow-wrap:anywhere]">{runbook.locator}</dd>
        <dt className="text-fg-muted">Version</dt>
        <dd className="m-0 mono">{runbook.version}</dd>
        <dt className="text-fg-muted">Host commands</dt>
        <dd className="m-0">{runbook.hostCommands === "on" ? "on" : "off"}</dd>
      </dl>
      {runbook.url ? (
        <p className="m-0 text-sm">
          <a
            href={runbook.url}
            className="text-fg-accent underline-offset-2 hover:underline"
            rel="noreferrer"
          >
            Open the document
          </a>
        </p>
      ) : null}
    </div>
  );

  const earlier =
    runs.length === 0 ? (
      <p className="m-0 text-sm text-fg-muted">This runbook has not been run yet.</p>
    ) : (
      <ul aria-label="Earlier runs" className="m-0 list-none divide-y rounded-md border p-0">
        {runs.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm">
            <Link
              to={runbookPath(r.runbookId, r.id)}
              aria-current={r.id === selected ? "true" : undefined}
              className="mono text-fg-accent underline-offset-2 hover:underline"
            >
              {formatTime(r.startedAt)}
            </Link>
            <span>{runLine(r)}</span>
          </li>
        ))}
      </ul>
    );

  return (
    <section className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-fg-muted">
        <Link to="/agents" className="text-fg-accent underline-offset-2 hover:underline">
          Automation
        </Link>{" "}
        ›{" "}
        <Link to="/agents#runbooks" className="text-fg-accent underline-offset-2 hover:underline">
          Runbooks
        </Link>{" "}
        › <span aria-current="page">{runbook.title}</span>
      </nav>

      <header data-slot="runbook-brief" className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="m-0 text-2xl font-semibold [overflow-wrap:anywhere]">{runbook.title}</h1>
          <RunMark run={run} lastRun={lastRun} />
        </div>
        <p className="m-0 text-sm text-fg-muted">
          {entity ? (
            <>
              For <span className="mono">{entity}</span> ·{" "}
            </>
          ) : null}
          {counts}
        </p>
        {runbook.truncated ? (
          <p className="m-0 text-sm text-fg-muted">The document is long; its end is not shown.</p>
        ) : null}
        {runbook.paramsError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {runbook.paramsError}
          </p>
        ) : null}
      </header>

      {run ? (
        <RunBand
          run={run}
          selected={selectedRunId !== null}
          total={run.steps.length}
          busy={busy}
          onStartAnother={() => void press()}
          skipped={skippedNames}
        />
      ) : runbook.runnableSteps > 0 ? (
        <StartBlock
          cells={cells}
          intro={intro}
          hostCommands={runbook.hostCommands}
          busy={busy}
          onStart={() => void press()}
        />
      ) : intro ? (
        <p className="m-0 text-sm">{intro}</p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <SectionTabs
        label="Runbook detail"
        value={tab}
        onValueChange={setTab}
        tabs={[
          { id: "steps", label: "Steps", count: cells.length },
          { id: "about", label: "About this runbook" },
          { id: "runs", label: "Earlier runs", count: runs.length },
        ]}
        panels={{ steps: stepList, about, runs: earlier }}
      />

      <RunDialog
        open={dialog}
        onOpenChange={setDialog}
        title={runbook.title}
        params={runbook.params}
        entity={null}
        onStart={begin}
      />
      <OpenRunDialog
        open={guard !== null}
        onOpenChange={(open) => {
          if (!open) setGuard(null);
        }}
        step={openElsewhere === null ? null : openElsewhere + 1}
        total={guard?.steps.length ?? 0}
        onContinue={() => {
          if (guard) navigate(runbookPath(runbook.id, guard.id));
          setGuard(null);
        }}
        onStartNew={startNew}
      />
    </section>
  );
}

/** The title's run-state mark: the open run, the finished run, or the last run. */
function RunMark({ run, lastRun }: { run: RunbookRunView | null; lastRun: RunbookRunView | null }) {
  const shown = run ?? lastRun;
  if (!shown) {
    return (
      <span data-slot="run-mark" className="inline-flex items-center gap-1 text-sm text-fg-muted">
        <StateIcon icon="CircleDashed" className="size-4 text-ic-neutral" />
        Not run yet
      </span>
    );
  }
  if (run?.state === "open") {
    return (
      <span data-slot="run-mark" className="inline-flex items-center gap-1 text-sm">
        <StateIcon icon="HalfCircle" className="size-4 text-ic-accent" />
        Run open
      </span>
    );
  }
  return (
    <span data-slot="run-mark" className="inline-flex items-center gap-1 text-sm">
      <StateIcon icon="CircleCheck:filled" className="size-4 text-ic-ok" />
      {run ? "Run finished" : `Last run ${formatTime(shown.startedAt)}, finished`}
    </span>
  );
}
