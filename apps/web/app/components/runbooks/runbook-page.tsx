// The runbook page (spec 152, building on spec 118 D8): a brief, one main button or band, then
// tabs. Steps read one line each and only a step opens in place. The reads run on their own up to
// the next command; a step that writes shows its preview first, as before. The run is a record;
// the page only asks the API to run a step.
import type {
  PlanDetailView,
  RunbookCellView,
  RunbookRunView,
  RunbookStepPreview,
  RunbookStepView,
  RunbookView,
} from "@infra-plane/contracts";
import { StateIcon } from "@infra-plane/ui/components/ds/icons";
import { SectionTabs } from "@infra-plane/ui/components/ds/section-tabs";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, applyPlan, decidePlan, formatTime, gateRefusalText, getPlan } from "~/lib/api";
import {
  approveRunbookRun,
  briefLine,
  commandCount,
  commandsToApprove,
  fingerprintsOf,
  getRunbookRun,
  getRunbookRuns,
  isCoveredStep,
  isWriteCell,
  openRunOf,
  planMatchesPreview,
  proseBlocks,
  runApproved,
  runbookPath,
  runLine,
  runReadsOn,
  skipRunbookStep,
  startRunWithReads,
  stepRunbookRun,
  waitingIndex,
} from "~/lib/runbooks";
import { OpenRunDialog } from "./open-run-dialog";
import { Prose } from "./prose";
import { RunDialog } from "./run-dialog";
import { CommandsOffer } from "./runbook-approval";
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
  const [searchParams] = useSearchParams();
  // ADR-0131: the way to approve the commands, chosen at the start and carried to the run's page.
  const [approveOnce, setApproveOnce] = useState(false);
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
  // Spec 153: the plans of waiting steps, by plan id, and what the in-step press found.
  const [plans, setPlans] = useState<Record<string, PlanDetailView>>({});
  const [differs, setDiffers] = useState<Record<string, boolean>>({});
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [previewError, setPreviewError] = useState<{ step: number; message: string } | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const previewTried = useRef(new Set<string>());
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setRuns(initialRuns);
    setSelected(selectedRunId ?? openRunOf(initialRuns)?.id ?? null);
    setPreview(null);
    previewTried.current.clear();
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

  const readsOn = useCallback((r: RunbookRunView) => runReadsOn(r, csrf), [csrf]);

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

  const loadPlan = useCallback(async (id: string): Promise<PlanDetailView> => {
    const p = await getPlan(id);
    setPlans((all) => ({ ...all, [id]: p }));
    return p;
  }, []);

  // A step waiting on a plan shows that plan in place; read it again whenever the run is.
  useEffect(() => {
    for (const s of run?.steps ?? []) {
      if (s.state === "waiting-plan" && s.planId) void loadPlan(s.planId).catch(() => undefined);
    }
  }, [run, loadPlan]);

  // The waiting step that writes shows its preview without a press (fetching one changes nothing).
  useEffect(() => {
    if (!run || run.state !== "open" || run.nextStep === null) return;
    const idx = run.nextStep;
    const s = run.steps[idx];
    if (!s || s.state !== "pending" || s.invalid || !isWriteCell(s)) return;
    // A command the run's approval covers runs on the operator's press, not through a preview.
    if (isCoveredStep(run, idx)) return;
    if (preview?.step === idx) return;
    const key = `${run.id}:${idx}`;
    if (previewTried.current.has(key)) return;
    previewTried.current.add(key);
    void stepRunbookRun(run.id, { step: idx }, csrf)
      .then((out) => {
        replace(out.run);
        if (out.preview) setPreview({ step: idx, value: out.preview });
        setPreviewError(null);
      })
      .catch((e: unknown) => setPreviewError({ step: idx, message: gateRefusalText(e) }));
  }, [run, preview, csrf, replace]);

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

  /** ADR-0131: record the one approval of the commands exactly as they were shown. */
  const approveCommands = () =>
    run &&
    act(async () => {
      const shown = fingerprintsOf(commandsToApprove(run));
      if (shown === null) return;
      replace(await approveRunbookRun(run.id, shown, csrf));
      dropOffer();
    });

  /** ADR-0131: the operator's press runs the covered commands, and the reads between them. */
  const runApprovedCommands = () =>
    run &&
    act(async () => {
      const out = await runApproved(run.id, csrf);
      replace(out.run);
      setPreview(null);
      if (!out.preview) replace(await readsOn(out.run));
    });

  const dropOffer = () => {
    navigate(runbookPath(runbook.id, run?.id), { replace: true });
  };

  /** Reload the run after a plan was decided or applied, and run the reads that follow. */
  const refreshAfter = async (runId: string) => {
    const next = await getRunbookRun(runId);
    replace(next);
    if (
      next.steps.some(
        (s) => s.state === "succeeded" && runRef.current?.steps[s.index]?.state !== "succeeded",
      )
    ) {
      replace(await readsOn(next));
    }
  };

  /**
   * ADR-0132 decision 2: confirm the step (which proposes the plan), approve the plan only if it
   * is the one shown, then apply it. Each call is the existing API and is checked on its own.
   */
  const approveStep = (index: number, andRun: boolean) =>
    run &&
    act(async () => {
      const before = run.steps[index] as RunbookStepView;
      let plan: PlanDetailView;
      if (before.state === "waiting-plan" && before.planId) {
        // The plan is already on screen with its own text; the operator decides on that.
        plan = await loadPlan(before.planId);
      } else {
        const shown = preview?.step === index ? preview.value : null;
        const out = await stepRunbookRun(run.id, { step: index, confirm: true }, csrf);
        replace(out.run);
        setPreview(null);
        const after = out.run.steps[index];
        if (!after?.planId) return;
        plan = await loadPlan(after.planId);
        if (plan.destructive) return;
        if (shown === null || !planMatchesPreview(shown, before, plan)) {
          setDiffers((d) => ({ ...d, [plan.id]: true }));
          return;
        }
      }
      // A plan the guard tainted is reviewed on the plan page (spec 173 D8), never approved here.
      if (plan.destructive || (plan.warnings?.length ?? 0) > 0 || plan.taint !== undefined) return;
      setRefusals((r) => ({ ...r, [plan.id]: "" }));
      try {
        await decidePlan(plan.id, "approve", plan.version, csrf);
      } catch (e) {
        await loadPlan(plan.id).catch(() => undefined);
        if (e instanceof ApiError && (e.code === "stale-version" || e.status === 409)) {
          setDiffers((d) => ({ ...d, [plan.id]: true }));
          return;
        }
        throw e;
      }
      if (andRun) {
        try {
          await applyPlan(plan.id, csrf);
        } catch (e) {
          setRefusals((r) => ({ ...r, [plan.id]: gateRefusalText(e) }));
        }
      }
      await loadPlan(plan.id).catch(() => undefined);
      await refreshAfter(run.id);
    });

  const runNow = (index: number) =>
    run &&
    act(async () => {
      const planId = (run.steps[index] as RunbookStepView).planId;
      if (!planId) return;
      setRefusals((r) => ({ ...r, [planId]: "" }));
      try {
        await applyPlan(planId, csrf);
      } catch (e) {
        setRefusals((r) => ({ ...r, [planId]: gateRefusalText(e) }));
      }
      await loadPlan(planId).catch(() => undefined);
      await refreshAfter(run.id);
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
    const started = await startRunWithReads({ runbookId: runbook.id, params }, csrf);
    setDialog(false);
    setGuard(null);
    await refreshRuns();
    navigate(runbookPath(runbook.id, started.id, approveOnce && commandCount(cells) >= 2));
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

  const toApprove = run ? commandsToApprove(run) : [];
  const offering =
    run !== null &&
    run.state === "open" &&
    run.approval === null &&
    searchParams.get("approve") === "once" &&
    toApprove.length > 0;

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

  const planIdAt = (i: number) => run?.steps.find((s) => s.index === i)?.planId ?? null;
  const planOf = (i: number) => {
    const id = planIdAt(i);
    return id ? (plans[id] ?? null) : null;
  };
  const differsOf = (i: number) => {
    const id = planIdAt(i);
    return id ? differs[id] === true : false;
  };
  const refusalOf = (i: number) => {
    const id = planIdAt(i);
    return id ? refusals[id] || null : null;
  };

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
          plan={planOf(cell.index)}
          differs={differsOf(cell.index)}
          refusal={refusalOf(cell.index)}
          previewError={previewError?.step === cell.index ? previewError.message : null}
          nowMs={nowMs}
          onApproveAndRun={() => void approveStep(cell.index, true)}
          onApproveOnly={() => void approveStep(cell.index, false)}
          onRunNow={() => void runNow(cell.index)}
          busy={busy}
          skipping={skipping?.step === cell.index ? skipping.reason : null}
          onRun={() => void runStep({ step: cell.index })}
          onConfirm={() => void runStep({ step: cell.index, confirm: true })}
          onCancelPreview={() => setPreview(null)}
          onSkipStart={() => setSkipping({ step: cell.index, reason: "" })}
          onSkipReason={(reason) => setSkipping({ step: cell.index, reason })}
          onSkipCancel={() => setSkipping(null)}
          onSkip={() => void skip()}
          covered={isCoveredStep(run, cell.index)}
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
          onRunApproved={() => void runApprovedCommands()}
        />
      ) : runbook.runnableSteps > 0 ? (
        <StartBlock
          cells={cells}
          intro={intro}
          hostCommands={runbook.hostCommands}
          busy={busy}
          onStart={() => void press()}
          approveOnce={approveOnce}
          onApproveOnce={setApproveOnce}
        />
      ) : intro ? (
        <p className="m-0 text-sm">{intro}</p>
      ) : null}

      {offering ? (
        <CommandsOffer
          steps={toApprove}
          busy={busy}
          labelOf={(s) =>
            stepLabel(
              cells.find((c) => c.index === s.index),
              s,
            )
          }
          onApprove={() => void approveCommands()}
          onAskEach={dropOffer}
        />
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <SectionTabs
        label="Runbook detail"
        defaultValue="steps"
        tabs={[
          { id: "steps", label: <TabLabel text="Steps" count={cells.length} />, content: stepList },
          { id: "about", label: "About this runbook", content: about },
          {
            id: "runs",
            label: <TabLabel text="Earlier runs" count={runs.length} />,
            content: earlier,
          },
        ]}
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

/**
 * A tab label with a plain count (steps, runs). The shared tab's own `count` is an "N need you"
 * badge hidden at zero, which is not what these numbers mean, so the number rides in the label.
 */
function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <>
      {text}
      <span className="font-mono text-xs tabular-nums text-fg-muted">{count}</span>
    </>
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
