// The answer-quality eval service's wiring (spec 068, D5): the golden sets on offer and the
// service that runs them through the app's own Qa service.
//
// Which sets are offered: the deployment's own (IP_EVAL_SETS, read by config at start-up) and, when
// the fake document source is in use (IP_FAKE_SOURCE, the demo stack), the repo's demo set. The
// demo set is tied to the fake source and not to a flag of its own because its cases only make
// sense over the demo corpus: where that source is on, the demo set is right there and needs no
// switch; anywhere else it would only fail.
import { accessSync, constants, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type GoldenSet, goldenSetSchema } from "@infra-plane/contracts";
import {
  createEvalDraftService,
  createEvalMatrixService,
  createEvalService,
  type EvalDraftService,
  type EvalMatrixService,
  type EvalService,
  type EvalSetFiles,
  type LlmProviderPort,
  type ModelService,
  type Qa,
  type RecordStorePort,
} from "@infra-plane/core";
import type { Config } from "./config.js";
import { loadJudgeCalibration } from "./models-wiring.js";
import { createTaskWorldFactory } from "./task-world.js";

/** `evals/golden/demo.json` at the repository root (and at /app in the image). */
export const DEMO_SET_FILE = fileURLToPath(
  new URL("../../../evals/golden/demo.json", import.meta.url),
);

/** Reads the repo's demo set; throws when the file is missing or not a golden set. */
export const loadDemoSet = (file = DEMO_SET_FILE): GoldenSet => {
  const parsed = goldenSetSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) throw new Error("the demo golden set is not valid");
  return parsed.data;
};

export interface EvalsDeps {
  readonly config: Pick<Config, "evalSets" | "fakeSource">;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly qa: Qa;
  /**
   * The deployment's configured model (spec 170 D9): task cases run it in task worlds of fakes,
   * which is what makes them useful against real models. Null: task cases fail, answer cases run.
   */
  readonly llm?: LlmProviderPort | null;
  /**
   * The model service (spec 122): a comparison answers one role with another model per run through
   * it (spec 176 D4). Absent: no comparison, and a judge run measures no rates.
   */
  readonly models?: ModelService | undefined;
}

export const buildEvals = (d: EvalsDeps): EvalService =>
  createEvalService({
    store: d.store,
    qa: d.qa,
    clock: d.clock,
    sets: [...(d.config.fakeSource ? [loadDemoSet()] : []), ...d.config.evalSets],
    // A task case never runs on the deployment's own adapters, store or audit chain: each trial
    // gets a world of its own built from store-memory and fakes.
    worlds: createTaskWorldFactory({ llm: () => d.llm ?? null, clock: d.clock }),
    ...(d.models
      ? {
          overrides: d.models,
          // A judge comparison also measures the judge over the calibration cases (spec 176 D2).
          judge: { cases: loadJudgeCalibration(), llm: d.models.llm },
        }
      : {}),
  });

/** The model comparison (spec 176 D4); null without a model service. */
export const buildEvalMatrix = (d: {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly evals: EvalService;
  readonly models: ModelService | undefined;
}): EvalMatrixService | null =>
  d.models
    ? createEvalMatrixService({
        store: d.store,
        clock: d.clock,
        evals: d.evals,
        models: d.models,
      })
    : null;

/**
 * The files of the sets named in IP_EVAL_SETS, for "Add to set" (spec 176 D3). A set is writable
 * while its file exists and the process may write it; the repo's demo set has no file here, so it
 * is never written. Nothing is written without the operator's confirmation, which the draft
 * service checks.
 */
export const createEvalSetFiles = (files: Readonly<Record<string, string>>): EvalSetFiles => ({
  writable: () =>
    Object.entries(files)
      .filter(([, path]) => {
        try {
          accessSync(path, constants.R_OK | constants.W_OK);
          return true;
        } catch {
          return false;
        }
      })
      .map(([name]) => name),
  read: (name) => {
    const path = files[name];
    if (path === undefined) throw new Error("no such set file");
    return readFileSync(path, "utf8");
  },
  write: (name, text) => {
    const path = files[name];
    if (path === undefined) throw new Error("no such set file");
    writeFileSync(path, text, "utf8");
  },
});

export const buildEvalDrafts = (d: {
  readonly config: Pick<Config, "evalSetFiles">;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly evals: EvalService;
}): EvalDraftService =>
  createEvalDraftService({
    store: d.store,
    clock: d.clock,
    files: createEvalSetFiles(d.config.evalSetFiles),
    registry: d.evals,
  });
