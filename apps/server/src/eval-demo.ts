// The demo eval (spec 068 T005, D4): the golden set `evals/golden/demo.json` run through the real
// Q&A service with the scripted demo model, the demo document source and the fake hypervisor's
// live source, all in memory. With fakes the numbers are deterministic, so a run that misses
// `evals/golden/demo.thresholds.json` means retrieval, citation or abstention logic regressed.

import {
  type EvalThresholds,
  evalThresholdsSchema,
  type GoldenSet,
  goldenSetSchema,
  type ThresholdFailure,
} from "@infra-plane/contracts";
import {
  checkThresholds,
  createAuditService,
  createInventoryService,
  createKnowledgeService,
  createQa,
  type EvalRunResult,
  type OperationServices,
  operationRegistry,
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

const EVAL_ACTOR = {
  kind: "operator",
  subject: "eval",
  issuer: "https://eval.example.internal",
} as const;

export interface DemoEvalOptions {
  /** Document items to remove before the run: a regression test for a dropped citation. */
  readonly removeItems?: readonly string[];
}

export interface DemoEvalOutcome {
  readonly result: EvalRunResult;
  readonly failures: ThresholdFailure[];
}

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
  const result = await runGoldenSet({ qa, store, actor: EVAL_ACTOR }, set, {
    caseDeadlineMs: 60_000,
  });
  await qa.idle();
  return { result, failures: checkThresholds(result.totals, result.cases, thresholds) };
};

const pct = (n: number | null): string => (n === null ? "n/a" : `${(n * 100).toFixed(1)}%`);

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
