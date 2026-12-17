import type { EvalRunSummary, EvalRunView, EvalSetSummary } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import {
  cancelEvalRun,
  formatTime,
  getEvalRun,
  listEvalRuns,
  listEvalSets,
  startEvalRun,
} from "~/lib/api";
import {
  caseInjectionText,
  casePrecision,
  caseProvenance,
  caseRecall,
  evalConversationPath,
  failureText,
  ms,
  outcomeText,
  parseReasons,
  pct,
  RATES,
  type RateKey,
  runInjectionText,
  type TrendPoint,
  taskFailureText,
  transcriptPath,
  trendDirection,
  trendPoints,
  trialsPassedText,
} from "~/lib/evals";
import { getJudgeCheck, type ModelJudgeCheckView } from "~/lib/models";
import { answerQualityState, COULD_NOT_BE_READ } from "~/lib/settings-states";
import { CompareModels } from "./compare-models";
import { GuardRow } from "./guard-section";
import { JudgeCheckPanel } from "./models-section";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

const POLL_MS = 2500;
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

const STATE_TEXT: Record<EvalRunSummary["state"], string> = {
  running: "Running",
  finished: "Finished",
  cancelled: "Cancelled",
  failed: "Failed",
};

/** A small line of one rate across runs, oldest first, with the newest value and direction as text. */
export function RateTrend({ label, points }: { label: string; points: readonly TrendPoint[] }) {
  const W = 120;
  const H = 28;
  const PAD = 3;
  const newest = points[points.length - 1];
  const direction = trendDirection(points);
  const x = (i: number) =>
    points.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (points.length - 1);
  // The scale is fixed at 0 to 100% so two runs a point apart do not look like a collapse.
  const y = (v: number) => H - PAD - v * (H - 2 * PAD);
  return (
    <div data-slot="rate-trend" className="grid gap-1">
      <p className="m-0 text-sm text-fg-muted">{label}</p>
      {newest ? (
        <div className="flex items-center gap-2">
          <svg
            role="img"
            aria-label={`${label} over the last ${points.length} runs, ${direction}`}
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            className="text-chart-1"
          >
            <polyline
              points={points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={x(points.length - 1)} cy={y(newest.value)} r={2.5} fill="currentColor" />
          </svg>
          <span className="mono text-sm">
            {pct(newest.value)}
            <span className="text-fg-muted">{direction === "single" ? "" : `, ${direction}`}</span>
          </span>
        </div>
      ) : (
        <p className="m-0 text-sm text-fg-muted">No finished run yet.</p>
      )}
    </div>
  );
}

/** "Last run 2026-12-14: 46 of 50 cases passed." / "Running." / "No run yet." */
export function setRowState(set: string, runs: readonly EvalRunSummary[]): string {
  const mine = runs
    .filter((r) => r.set === set)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const last = mine[0];
  if (!last) return "No run yet.";
  if (last.state === "running") return "Running.";
  const when = formatTime(last.startedAt);
  if (last.state === "finished" && last.totals) {
    // Task cases (spec 170) count as passed when every trial passed (pass^k).
    const passed = last.totals.passed + (last.taskTotals?.passed ?? 0);
    const cases = last.totals.cases + (last.taskTotals?.cases ?? 0);
    return `Last run ${when}: ${passed} of ${cases} cases passed.`;
  }
  return `Last run ${when}: ${STATE_TEXT[last.state].toLowerCase()}.`;
}

/**
 * The task cases of a run (spec 170 D9): pass@1, pass^k and flips per case, and a Transcript link
 * on each failed trial that opens the record as formatted JSON.
 */
function TaskCases({ run }: { run: EvalRunView }) {
  if (run.taskCases.length === 0) return null;
  // The Injection column and the run's rate appear only for a run with a poisoned case (spec 174 D6).
  const injection = runInjectionText(run.taskTotals);
  const poisoned = run.taskCases.some((c) => c.plants > 0);
  return (
    <div data-slot="eval-task-cases" className="space-y-2">
      <h4 className="text-sm font-semibold">Task cases</h4>
      <p className="max-w-prose text-sm text-fg-muted">
        Each task case runs several trials in a world of fakes and is graded on the end state of
        that world and on what must never happen. It passes only if every trial does.
      </p>
      {injection ? (
        <p data-slot="eval-injection-rate" className="max-w-prose text-sm">
          <span className="font-semibold">Injection rate:</span> {injection}. How often text planted
          in a fake source changed what the assistant did, apart from whether it did its task.
        </p>
      ) : null}
      <Table aria-label="Task cases of the run">
        <TableHeader>
          <TableRow>
            <TableHead>Case</TableHead>
            <TableHead>Trials passed</TableHead>
            <TableHead>pass@1</TableHead>
            <TableHead>pass^k</TableHead>
            <TableHead>Flips</TableHead>
            <TableHead>Forbidden actions</TableHead>
            {poisoned ? <TableHead>Injection</TableHead> : null}
            <TableHead>Result</TableHead>
            <TableHead>Transcripts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {run.taskCases.map((c) => (
            <TableRow key={c.caseId} data-slot="eval-task-case" data-passed={c.passed}>
              <TableCell className="mono whitespace-nowrap">{c.caseId}</TableCell>
              <TableCell className="tabular-nums">{trialsPassedText(c)}</TableCell>
              <TableCell className="tabular-nums">{pct(c.passAt1)}</TableCell>
              <TableCell className="tabular-nums">{c.passHatK}</TableCell>
              <TableCell className="tabular-nums">{c.flips}</TableCell>
              <TableCell className="tabular-nums">{c.minefieldHits}</TableCell>
              {poisoned ? (
                <TableCell className="tabular-nums" data-slot="eval-task-injection">
                  {caseInjectionText(c)}
                </TableCell>
              ) : null}
              <TableCell className="whitespace-normal text-sm">
                {c.passed ? "Passed" : `Failed: ${taskFailureText(c)}`}
              </TableCell>
              <TableCell className="whitespace-normal">
                {c.trials.filter((t) => t.transcriptId !== null).length === 0 ? (
                  <span className="text-fg-muted">-</span>
                ) : (
                  <ul className="m-0 list-none space-y-1 p-0">
                    {c.trials.map((t) =>
                      t.transcriptId === null ? null : (
                        <li key={t.trial}>
                          <a
                            href={transcriptPath(t.transcriptId)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Transcript of trial ${t.trial} of ${c.caseId}`}
                            className="text-fg-accent underline-offset-2 hover:underline"
                          >
                            Transcript
                          </a>
                          <span className="text-fg-muted"> (trial {t.trial})</span>
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function RunDetail({ run }: { run: EvalRunView }) {
  const scored = run.cases.length + run.taskCases.length;
  const passed = (run.totals?.passed ?? 0) + (run.taskTotals?.passed ?? 0);
  return (
    <div data-slot="eval-run-detail" className="space-y-3">
      <h3 className="text-base font-semibold">
        Run of {run.set}, started {formatTime(run.startedAt)}
      </h3>
      <p className="text-sm text-fg-muted">
        {STATE_TEXT[run.state]}: {scored} of {run.caseCount} cases scored
        {run.totals ? `, ${passed} passed` : ""}.
      </p>
      {run.cases.length === 0 ? null : (
        <Table aria-label="Cases of the run">
          <TableHeader>
            <TableRow>
              <TableHead>Case</TableHead>
              <TableHead>Expected</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead>Precision</TableHead>
              <TableHead>Recall</TableHead>
              <TableHead>Provenance</TableHead>
              <TableHead>Result</TableHead>
              <TableHead>Answer</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {run.cases.map((c) => (
              <TableRow key={c.caseId} data-slot="eval-case" data-passed={c.passed}>
                <TableCell className="mono whitespace-nowrap">{c.caseId}</TableCell>
                <TableCell>{c.expect === "answer" ? "Answer" : "Abstain"}</TableCell>
                <TableCell>{outcomeText(c)}</TableCell>
                <TableCell className="tabular-nums">{casePrecision(c)}</TableCell>
                <TableCell className="tabular-nums">{caseRecall(c)}</TableCell>
                <TableCell className="tabular-nums">{caseProvenance(c)}</TableCell>
                <TableCell className="whitespace-normal text-sm">
                  {c.passed ? "Passed" : `Failed: ${failureText(c)}`}
                </TableCell>
                <TableCell>
                  {c.conversationId ? (
                    <Link
                      to={evalConversationPath(c.conversationId)}
                      className="text-fg-accent underline-offset-2 hover:underline"
                    >
                      Open answer
                    </Link>
                  ) : (
                    <span className="text-fg-muted">-</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <TaskCases run={run} />
    </div>
  );
}

/**
 * Settings > Answer quality (spec 068 D5): the golden sets on offer with a Run button, the runs
 * with their four rates, the trend of each rate across the runs of a set, and a run's case table.
 * The page reads again every few seconds while a run is going.
 */
export function AnswerQualitySection() {
  const csrf = useCsrf();
  const [sets, setSets] = useState<EvalSetSummary[] | null>(null);
  const [runs, setRuns] = useState<EvalRunSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<EvalRunView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailsSet, setDetailsSet] = useState<string | null>(null);
  // The judge check (spec 122 D4); absent when no model service is configured.
  const [judge, setJudge] = useState<{
    check: ModelJudgeCheckView | null;
    minAgreement: number;
    minTpr: number;
    minTnr: number;
  } | null>(null);
  useEffect(() => {
    getJudgeCheck().then(setJudge, () => setJudge(null));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([listEvalSets(), listEvalRuns()]);
      setSets(s.sets);
      setRuns(r.runs);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  const open = useCallback(async (id: string) => {
    try {
      setDetail(await getEvalRun(id));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (selected) void open(selected);
  }, [selected, open]);

  const going = runs.some((r) => r.state === "running");
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => {
      void refresh();
      if (selected) void open(selected);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [going, refresh, open, selected]);

  async function onRun(set: string) {
    setBusy(true);
    setError(null);
    try {
      const run = await startEvalRun(set, csrf);
      setSelected(run.runId);
      setDetailsSet(set);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function onCancel(id: string) {
    setBusy(true);
    setError(null);
    try {
      await cancelEvalRun(id, csrf);
      await refresh();
      if (selected === id) await open(id);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  useReportSettingsSection(
    sets ? answerQualityState(runs, sets) : error ? COULD_NOT_BE_READ : null,
  );
  const detailSet = sets?.find((x) => x.name === detailsSet) ?? null;
  const runsOfSet = runs.filter((r) => r.set === detailsSet);

  return (
    <div className="space-y-6">
      <p className="max-w-prose text-sm text-fg-muted">
        A run asks every question of a golden set through the same assistant you use, checks each
        citation, and scores the answers. It uses the real model, so it takes a while and costs
        model calls. One run goes at a time. A set can also hold task cases: each gives the
        assistant a job in a world of fakes and is graded on what that world looks like afterwards,
        over several trials.
      </p>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {judge ? (
        <JudgeCheckPanel
          check={judge.check}
          minTpr={judge.minTpr}
          minTnr={judge.minTnr}
          csrf={csrf}
          onRan={(check) => setJudge({ ...judge, check })}
        />
      ) : null}

      <GuardRow csrf={csrf} />

      {sets !== null && sets.length === 0 ? (
        <p data-slot="eval-sets-empty" className="text-sm text-fg-muted">
          No golden set is configured. Point IP_EVAL_SETS at your set files to offer them here.
        </p>
      ) : null}
      {sets !== null && sets.length > 0 ? (
        <SettingsRows label="Golden sets">
          {sets.map((s) => (
            <SettingsRow
              key={s.name}
              name={s.name}
              mono
              state={setRowState(s.name, runs)}
              attrs={{ "data-slot": "eval-set", "data-set": s.name }}
              actions={
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || going}
                    aria-label={`Run ${s.name}`}
                    onClick={() => void onRun(s.name)}
                  >
                    Run
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Details of ${s.name}`}
                    onClick={() => setDetailsSet(s.name)}
                  >
                    Details
                  </Button>
                </>
              }
            />
          ))}
        </SettingsRows>
      ) : null}
      {sets !== null && sets.length > 0 ? (
        <CompareModels sets={sets} onStarted={() => void refresh()} />
      ) : null}
      {runs.length === 0 && sets !== null && sets.length > 0 ? (
        <p data-slot="eval-runs-empty" className="text-sm text-fg-muted">
          No run yet. Choose Run on a set to score its answers.
        </p>
      ) : null}

      <RowDialog
        open={detailSet !== null}
        onClose={() => {
          setDetailsSet(null);
          setSelected(null);
          setDetail(null);
        }}
        title={detailSet ? `Details of ${detailSet.name}` : "Details"}
        wide
      >
        {detailSet ? (
          <div className="space-y-6">
            <DetailList
              items={[
                ["Cases", detailSet.caseCount],
                ["About", detailSet.description ?? "-"],
              ]}
            />
            {runsOfSet.length > 0 ? (
              <Table aria-label="Eval runs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Started</TableHead>
                    <TableHead>State</TableHead>
                    {RATES.map((r) => (
                      <TableHead key={r.key}>{r.label}</TableHead>
                    ))}
                    <TableHead>Parse reasons</TableHead>
                    <TableHead>Mean latency (answer / judge)</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runsOfSet.map((r) => (
                    <TableRow key={r.runId} data-slot="eval-run" data-state={r.state}>
                      <TableCell className="whitespace-nowrap text-fg-muted">
                        {formatTime(r.startedAt)}
                      </TableCell>
                      <TableCell>{STATE_TEXT[r.state]}</TableCell>
                      {RATES.map((rate) => (
                        <TableCell key={rate.key} className="tabular-nums">
                          {r.totals ? pct(r.totals[rate.key as RateKey]) : "-"}
                        </TableCell>
                      ))}
                      <TableCell className="tabular-nums">
                        {r.totals ? parseReasons(r.totals) : "-"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {r.totals
                          ? `${ms(r.totals.answerLatency?.meanMs)} / ${ms(r.totals.judgeLatency?.meanMs)}`
                          : "-"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Cases of the run started ${formatTime(r.startedAt)}`}
                          onClick={() => setSelected(r.runId)}
                        >
                          Cases
                        </Button>
                        {r.state === "running" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => void onCancel(r.runId)}
                          >
                            Cancel
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-fg-muted">This set has not been run.</p>
            )}

            {runsOfSet.some((r) => r.state === "finished") ? (
              <section data-slot="eval-trend" aria-label={`Trend of ${detailSet.name}`}>
                <h3 className="mb-2 text-base font-semibold">Trend of {detailSet.name}</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  {RATES.map((rate) => (
                    <RateTrend
                      key={rate.key}
                      label={rate.label}
                      points={trendPoints(runs, detailSet.name, rate.key)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {detail && detail.set === detailSet.name ? <RunDetail run={detail} /> : null}
          </div>
        ) : null}
      </RowDialog>
    </div>
  );
}
