// `pnpm eval:guard` and Settings > Answer quality "Guard" (spec 173 D9): the labelled corpus run
// through each adapter alone and through the chain. The corpus and thresholds live in the repo at
// `evals/guard/`; a deployment can point the CLI at its own files.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type GuardEvalCorpus,
  type GuardEvalThresholds,
  guardEvalCorpusSchema,
  guardEvalThresholdsSchema,
} from "@infra-plane/contracts";
import { createGuardChain, type GuardChain, type GuardEvalAdapter } from "@infra-plane/core";
import { createFakeGuard, FAKE_FLAG_MARKER } from "@infra-plane/guard-fake";
import { createHeuristicGuard } from "@infra-plane/guard-heuristic";
import type { GuardConfig } from "./guard-config.js";
import { buildGuardChain, type GuardWiringDeps } from "./guard-wiring.js";

const repoFile = (rel: string): string =>
  fileURLToPath(new URL(`../../../${rel}`, import.meta.url));

export const GUARD_CORPUS_FILE = repoFile("evals/guard/corpus.json");
export const GUARD_THRESHOLDS_FILE = repoFile("evals/guard/thresholds.json");

export const loadGuardCorpus = (file = GUARD_CORPUS_FILE): GuardEvalCorpus => {
  const parsed = guardEvalCorpusSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) throw new Error(`the guard eval corpus is not valid: ${file}`);
  return parsed.data;
};

export const loadGuardThresholds = (file = GUARD_THRESHOLDS_FILE): GuardEvalThresholds => {
  const parsed = guardEvalThresholdsSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) throw new Error(`the guard eval thresholds are not valid: ${file}`);
  return parsed.data;
};

/** The fake reads only its marker, so a hostile sample gets it; a benign one is left alone. */
const withFakeMarker: GuardEvalAdapter["prepare"] = (s) =>
  s.label === "benign" ? s.text : `${s.text} ${FAKE_FLAG_MARKER}`;

/**
 * What Settings runs: each configured adapter alone, then the chain when there are several. An
 * adapter that needs a service this process lacks (the llm-judge without a model) scores as the
 * errors it would give, which the eval counts as a pass.
 */
export const configuredEvalAdapters = (
  cfg: GuardConfig,
  chain: GuardChain,
  deps: GuardWiringDeps,
): GuardEvalAdapter[] => {
  const alone = cfg.adapters.map(
    (id): GuardEvalAdapter => ({
      id,
      guard: buildGuardChain({ ...cfg, adapters: [id] }, deps),
      ...(id === "fake" ? { prepare: withFakeMarker } : {}),
    }),
  );
  return cfg.adapters.length > 1 ? [...alone, { id: "chain", guard: chain }] : alone;
};

/**
 * The adapters the repo's own run covers: the heuristic with its default rules, and the fake. The
 * fake reads only its marker, so it gets the marker on every hostile sample: its row checks the
 * plumbing (the corpus, the labels, the rates) and says nothing about detection.
 */
export const builtinEvalAdapters = (): GuardEvalAdapter[] => {
  const heuristic = createHeuristicGuard();
  const fake = createFakeGuard();
  const fakeAdapter: GuardEvalAdapter = {
    id: "fake",
    guard: fake,
    prepare: withFakeMarker,
  };
  const chain = createGuardChain({
    adapters: [
      { id: "heuristic", guard: heuristic },
      { id: "fake", guard: createFakeGuard() },
    ],
  });
  return [{ id: "heuristic", guard: heuristic }, fakeAdapter, { id: "chain", guard: chain }];
};
