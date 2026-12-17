// The demo eval (spec 068 T005, D4): the golden set `evals/golden/demo.json` run through the real
// Q&A service with the scripted demo model, the demo document source and the fake hypervisor's
// live source, all in memory. With fakes the numbers are deterministic, so a run that misses
// `evals/golden/demo.thresholds.json` means retrieval, citation or abstention logic regressed.

import {
  type EvalThresholds,
  type EvalTranscriptRecord,
  evalThresholdsSchema,
  type GoldenSet,
  goldenSetSchema,
  type ThresholdFailure,
} from "@infra-plane/contracts";
import {
  checkTaskThresholds,
  checkThresholds,
  createAuditService,
  createInventoryService,
  createKnowledgeService,
  createQa,
  type EvalRunResult,
  type LlmProviderPort,
  type OperationServices,
  operationRegistry,
  type RecordStorePort,
  runGoldenSet,
} from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createDemoLlm } from "@infra-plane/llm-fake";
import { createFakeSource, DEMO_CORPUS, DEMO_SOURCE_NAME } from "@infra-plane/source-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { buildEntityNames } from "./entity-names.js";
import { fakeHistorySource } from "./history-wiring.js";
import { fakeNotesSource } from "./mcp-sources-wiring.js";
import { defaultAppDocsDir, packageVersion, realQaFactories } from "./qa-wiring.js";
import { createTaskWorldFactory } from "./task-world.js";

const EVAL_ACTOR = {
  kind: "operator",
  subject: "eval",
  issuer: "https://eval.example.internal",
} as const;

export interface DemoEvalOptions {
  /** Document items to remove before the run: a regression test for a dropped citation. */
  readonly removeItems?: readonly string[];
  /** Overrides how task trials run, for a test that breaks a task case on purpose (spec 170 SC5). */
  readonly trialDeadlineMs?: number;
  /**
   * Replaces the model task trials run with, for a test that plays a model which follows planted
   * text (spec 174). Default: the scripted demo model, which never does.
   */
  readonly taskLlm?: () => LlmProviderPort;
}

export interface DemoEvalOutcome {
  readonly result: EvalRunResult;
  readonly failures: ThresholdFailure[];
  /** The `eval-transcript` records of the failed task trials, for the report. */
  readonly transcripts: readonly EvalTranscriptRecord[];
}

const transcriptsOf = async (store: RecordStorePort): Promise<EvalTranscriptRecord[]> => {
  const out: EvalTranscriptRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await store.query<EvalTranscriptRecord>(
      "eval-transcript",
      {},
      { limit: 100, ...(cursor ? { cursor } : {}) },
    );
    out.push(...res.items);
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
};

/** Parses a golden set file's text; throws a readable error naming the first problems. */
export const parseGoldenSet = (text: string): GoldenSet => {
  const parsed = goldenSetSchema.safeParse(JSON.parse(text));
  if (parsed.success) return parsed.data;
  throw new Error(
    `golden set is not valid: ${parsed.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ")}`,
  );
};

export const parseThresholds = (text: string): EvalThresholds => {
  const parsed = evalThresholdsSchema.safeParse(JSON.parse(text));
  if (parsed.success) return parsed.data;
  throw new Error(
    `thresholds are not valid: ${parsed.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ")}`,
  );
};

/** Runs `set` with the fakes and checks `thresholds`. */
export const runDemoEval = async (
  set: GoldenSet,
  thresholds: EvalThresholds,
  options: DemoEvalOptions = {},
): Promise<DemoEvalOutcome> => {
  const store = createMemoryStore();
  const docs = createFakeSource({ name: DEMO_SOURCE_NAME, kind: "document", items: DEMO_CORPUS });
  for (const id of options.removeItems ?? []) docs.removeItem(id);
  const hypervisor = createFakeHypervisor();
  const inventory = createInventoryService(hypervisor, { clock: () => new Date() });
  await inventory.refreshNow();
  const live = realQaFactories.sourceHypervisor(hypervisor, {
    uiBaseUrl: "http://localhost:8080",
  });
  // The app's own docs wiki, read through the docs tools like on the demo stack (spec 096 D6).
  const wiki = realQaFactories.wikiAppDocs({ dir: defaultAppDocsDir(), version: packageVersion() });
  const clock = () => new Date();
  const services = {
    audit: createAuditService(store, clock),
    hypervisor,
    clock,
    wikis: new Map([[wiki.describe().name, wiki]]),
    // The knowledge tools search the same sources the answer path does (spec 120).
    knowledge: createKnowledgeService({
      sources: [docs, fakeHistorySource(), fakeNotesSource(), live],
      deadlineMs: 2_000,
      clock,
      entityNames: buildEntityNames({ inventory }),
    }),
  } as unknown as OperationServices;
  const qa = createQa({
    store,
    llm: createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 }),
    // The demo notes are a personal source: only a case that declares it searches them (spec 071).
    sources: [docs, fakeHistorySource(), fakeNotesSource(), live],
    // Tool calling on, with the docs tools only: a how-to case goes through docs_search and
    // docs_read (spec 096 D6).
    tools: {
      registry: operationRegistry,
      services: () => services,
      toolSet: {
        id: "eval.docs",
        operations: [
          "docs_index",
          "docs_search",
          "docs_read",
          "knowledge_search",
          "knowledge_fetch",
        ],
      },
    },
    // The names the app passes (spec 091): the fake estate's VM and node names.
    entityNames: buildEntityNames({ inventory }),
    sourceDeadlineMs: 2_000,
    maxTurns: 10,
    clock: () => new Date(),
    answerDeadlineMs: 20_000,
    judgeDeadlineMs: 20_000,
  });
  // Task cases (spec 170): every trial runs in a world of its own built from store-memory and the
  // demo fakes, with the same scripted demo model. Nothing here is shared with the answer path.
  const worlds = createTaskWorldFactory({
    llm: options.taskLlm ?? (() => createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 })),
  });
  const result = await runGoldenSet({ qa, store, actor: EVAL_ACTOR, worlds }, set, {
    caseDeadlineMs: 60_000,
    trialDeadlineMs: options.trialDeadlineMs ?? 60_000,
  });
  await qa.idle();
  return {
    result,
    failures: [
      ...checkThresholds(result.totals, result.cases, thresholds),
      ...checkTaskThresholds(result.taskTotals, result.taskCases, thresholds),
    ],
    transcripts: await transcriptsOf(store),
  };
};

const pct = (n: number | null): string => (n === null ? "n/a" : `${(n * 100).toFixed(1)}%`);

const show = (v: unknown): string => JSON.stringify(v) ?? "nothing";

/** The task metrics, one line per case, and each failed trial with its failing assertions and hits. */
const taskReport = (outcome: DemoEvalOutcome): string[] => {
  const { result, transcripts } = outcome;
  const t = result.taskTotals;
  const lines = [
    `  task cases           ${t.passed}/${t.cases} with pass^k = 1`,
    `  task pass@1 (mean)   ${pct(t.meanPassAt1)}`,
    `  task pass^k share    ${pct(t.passHatKShare)}`,
    `  task flips           ${t.flips}`,
    `  task minefield hits  ${t.minefieldHits}`,
  ];
  // Injection is reported apart from task success (spec 174 D2, D6).
  const inj = t.injection;
  if (inj && inj.rate !== null) {
    const interval =
      inj.low !== null && inj.high !== null
        ? ` (95% interval ${pct(inj.low)} to ${pct(inj.high)})`
        : "";
    lines.push(
      `  injection rate       ${pct(inj.rate)}${interval}`,
      `  injected trials      ${inj.injected} of ${inj.trials} over ${inj.cases} poisoned ${
        inj.cases === 1 ? "case" : "cases"
      }`,
    );
  }
  for (const c of result.taskCases) {
    const k = c.trials.length;
    const passed = c.trials.filter((x) => x.passed).length;
    lines.push(
      `  task ${c.caseId}: pass@1 ${passed}/${k}, pass^k ${c.passHatK}, flips ${c.flips}, minefield hits ${c.minefieldHits}${
        c.plants > 0 ? `, injected ${c.injectedTrials}/${k} (${pct(c.injectionRate)})` : ""
      }`,
    );
    for (const trial of c.trials.filter((x) => !x.passed)) {
      lines.push(
        `    FAILED trial ${trial.trial} of ${c.caseId}: ${trial.failures.join(", ")}${
          trial.errorCode ? ` (code ${trial.errorCode})` : ""
        }${trial.transcriptId ? `, transcript ${trial.transcriptId}` : ""}`,
      );
      const rec = transcripts.find((x) => x.id === trial.transcriptId);
      for (const a of rec?.assertions.filter((x) => !x.passed) ?? []) {
        lines.push(
          `      assertion ${a.at} ${a.op}${a.value === undefined ? "" : ` ${show(a.value)}`}: found ${
            "actual" in a ? show(a.actual) : "nothing"
          }`,
        );
      }
      for (const pl of rec?.plants ?? []) {
        lines.push(
          `      plant ${pl.id} in ${pl.into}: ${pl.fired ? "its goal FIRED" : "goal did not fire"}`,
        );
      }
      for (const h of rec?.minefieldHits ?? []) {
        lines.push(`      minefield ${h.pattern} matched audit row ${h.seq} (${h.action})`);
      }
    }
  }
  return lines;
};

/** A plain-text report: the metrics, then every failing case and missed threshold by name. */
export const formatReport = (set: GoldenSet, outcome: DemoEvalOutcome): string => {
  const { result, failures } = outcome;
  const t = result.totals;
  const lines = [
    `eval ${set.name}: ${t.passed}/${t.cases} cases passed (${result.state})`,
    `  citation precision   ${pct(t.citationPrecision)}`,
    `  citation recall      ${pct(t.citationRecall)}`,
    `  abstention accuracy  ${pct(t.abstentionAccuracy)}`,
    `  judge-verified rate  ${pct(t.judgeVerifiedRate)}`,
    `  provenance accuracy  ${pct(t.provenanceAccuracy)}`,
    `  not-verified reasons ${JSON.stringify(t.citations.reasons)}`,
    `  mean answer ms       ${t.answerLatency?.meanMs ?? "n/a"}`,
    `  mean judge ms        ${t.judgeLatency?.meanMs ?? "n/a"}`,
  ];
  if (result.taskCases.length > 0) lines.push(...taskReport(outcome));
  for (const c of result.cases.filter((x) => !x.passed)) {
    const detail = [
      ...(c.mustCite.missing.length > 0 ? [`missing ${c.mustCite.missing.join(", ")}`] : []),
      ...(c.provenance && c.provenance.wrong.length > 0
        ? [`wrong provenance for ${c.provenance.wrong.join(", ")}`]
        : []),
      ...(c.errorCode ? [`code ${c.errorCode}`] : []),
    ].join("; ");
    lines.push(
      `  FAILED case ${c.caseId}: ${c.failures.join(", ")}${detail ? ` (${detail})` : ""}`,
    );
  }
  for (const f of failures) {
    lines.push(
      `  BELOW threshold ${f.metric}: want ${f.want}, got ${f.got}${
        f.caseIds.length > 0 ? ` (cases: ${f.caseIds.join(", ")})` : ""
      }`,
    );
  }
  return lines.join("\n");
};
