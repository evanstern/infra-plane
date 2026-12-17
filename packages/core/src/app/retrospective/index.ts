export * from "./capture-stub.js";
export * from "./config.js";
export * from "./job.js";
export * from "./lesson-capture.js";
export * from "./memory-filing.js";
export * from "./miners/eval-cases.js";
export * from "./miners/knowledge-gaps.js";
export * from "./miners/lessons.js";
export * from "./miners/memory.js";
export * from "./miners/policy-hints.js";
export * from "./miners/policy-snippet.js";
export * from "./miners/runbook-drafts.js";
export * from "./miners/runbook-sequences.js";
export * from "./miners/targets.js";
export * from "./record.js";
export * from "./runbook-capture.js";
export * from "./runner.js";
export * from "./service.js";
export * from "./types.js";
export * from "./window.js";
export * from "./wording.js";

import { evalCaseMiner } from "./miners/eval-cases.js";
import { knowledgeGapMiner } from "./miners/knowledge-gaps.js";
import { lessonsMiner } from "./miners/lessons.js";
import { memoryMiner } from "./miners/memory.js";
import { policyHintsMiner } from "./miners/policy-hints.js";
import { runbookDraftsMiner } from "./miners/runbook-drafts.js";
import type { RetrospectiveMiner } from "./types.js";

/** The miners this build ships, by id. Later miners (memory) add one line. */
export const RETRO_MINERS: readonly RetrospectiveMiner[] = [
  knowledgeGapMiner,
  evalCaseMiner,
  lessonsMiner,
  runbookDraftsMiner,
  policyHintsMiner,
  memoryMiner,
];
export * from "./schedule.js";
