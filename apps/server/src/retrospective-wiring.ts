// The weekly retrospective's wiring (spec 177): the runner, the service the API calls, the job kind
// an operator may schedule, and the tick that runs IP_RETRO_SCHEDULE. Built only when at least one
// miner is enabled (IP_RETRO_MINERS); with none, nothing is built and nothing runs.
//
// `screenProposal` is not passed yet: it waits for the guard port (spec 173, TASK-202). Until then
// the wording is not screened and a finding is tainted only through `turnTainted`, which is absent
// for the same reason.

import type { RecordStorePort } from "@infra-plane/core";
import {
  type AuditService,
  createRetroRunner,
  createRetroService,
  createRetrospectiveJob,
  createRetroTick,
  createWording,
  type EvalDraftService,
  type InboxService,
  type JobKind,
  type LlmProviderPort,
  RETRO_MINERS,
  type RetroService,
} from "@infra-plane/core";
import type { Config } from "./config.js";

export interface BuiltRetrospective {
  readonly service: RetroService;
  readonly job: JobKind;
  /** Driven by the 30 second ticker; runs the weekly slot when it is due. */
  readonly tick: () => Promise<void>;
}

export const buildRetrospective = (d: {
  readonly config: Pick<Config, "retro" | "timeZone">;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly audit: Pick<AuditService, "record">;
  readonly inbox: Pick<InboxService, "openResearch">;
  readonly evalDrafts: Pick<EvalDraftService, "create">;
  readonly llm: LlmProviderPort | null;
}): BuiltRetrospective | null => {
  if (d.config.retro.miners.length === 0) return null;
  let service: RetroService | undefined;
  const runner = createRetroRunner({
    store: d.store,
    clock: d.clock,
    miners: RETRO_MINERS,
    config: d.config.retro,
    wording: createWording({ ...(d.llm ? { llm: d.llm } : {}), clock: d.clock }),
    onRun: (run, actor) => (service as RetroService).auditRun(run, actor),
  });
  service = createRetroService({
    store: d.store,
    clock: d.clock,
    runner,
    audit: d.audit,
    inbox: d.inbox,
    evalDrafts: d.evalDrafts,
    // The API routes write one audit row per call, as every other route does.
    auditedByCaller: true,
  });
  const ticker = createRetroTick({
    runner,
    config: d.config.retro,
    timeZone: d.config.timeZone,
    clock: d.clock,
  });
  return { service, job: createRetrospectiveJob(runner), tick: () => ticker.tick() };
};
