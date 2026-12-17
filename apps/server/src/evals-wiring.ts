// The answer-quality eval service's wiring (spec 068, D5): the golden sets on offer and the
// service that runs them through the app's own Qa service.
//
// Which sets are offered: the deployment's own (IP_EVAL_SETS, read by config at start-up) and, when
// the fake document source is in use (IP_FAKE_SOURCE, the demo stack), the repo's demo set. The
// demo set is tied to the fake source and not to a flag of its own because its cases only make
// sense over the demo corpus: where that source is on, the demo set is right there and needs no
// switch; anywhere else it would only fail.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type GoldenSet, goldenSetSchema } from "@infra-plane/contracts";
import {
  createEvalService,
  type EvalService,
  type LlmProviderPort,
  type Qa,
  type RecordStorePort,
} from "@infra-plane/core";
import type { Config } from "./config.js";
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
  });
