export * from "./config.js";
export * from "./job.js";
export * from "./lesson-capture.js";
export * from "./miners/eval-cases.js";
export * from "./miners/knowledge-gaps.js";
export * from "./miners/lessons.js";
export * from "./record.js";
export * from "./runner.js";
export * from "./service.js";
export * from "./types.js";
export * from "./window.js";
export * from "./wording.js";

import { evalCaseMiner } from "./miners/eval-cases.js";
import { knowledgeGapMiner } from "./miners/knowledge-gaps.js";
import { lessonsMiner } from "./miners/lessons.js";
import type { RetrospectiveMiner } from "./types.js";

/** The miners this build ships, by id. Later miners (runbook drafts, memory, policy hints) add one line. */
export const RETRO_MINERS: readonly RetrospectiveMiner[] = [
  knowledgeGapMiner,
  evalCaseMiner,
  lessonsMiner,
];
export * from "./schedule.js";
