// Run and runtime records as the contract package's wire shapes (spec 052).
import type {
  AgentRuntimeView,
  DeepReadonly,
  RunSummaryView,
  RunView,
} from "@infra-plane/contracts";
import type { AgentRunRecord } from "./runs.js";
import type { AgentRuntimeRecord } from "./runtimes.js";

const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : String(d));

export const runView = (r: AgentRunRecord): DeepReadonly<RunView> => ({
  id: r.id,
  runtimeId: r.runtimeId,
  runtimeName: r.runtimeName,
  externalRef: r.externalRef,
  task: r.task,
  contextIds: r.contextIds,
  state: r.state,
  startedBy: r.startedBy,
  planIds: r.planIds,
  waitingOnPlanId: r.waitingOnPlanId,
  toolCalls: r.toolCalls,
  events: r.events,
  eventsDropped: r.eventsDropped,
  result: r.result,
  createdAt: iso(r.createdAt),
  updatedAt: r.updatedAt,
  finishedAt: r.finishedAt,
});

export const runSummaryView = (r: AgentRunRecord): DeepReadonly<RunSummaryView> => {
  const { events: _events, ...rest } = runView(r);
  return rest;
};

export const agentRuntimeView = (r: AgentRuntimeRecord): DeepReadonly<AgentRuntimeView> => ({
  id: r.id,
  name: r.name,
  kind: r.kind as AgentRuntimeView["kind"],
  baseUrl: r.baseUrl,
  apiKeyEnv: r.apiKeyEnv,
  keyId: r.keyId,
  keyPrefix: r.keyPrefix,
  createdAt: iso(r.createdAt),
  revokedAt: r.revokedAt,
});
