// Context engines (spec 082 D1, D2): the external engines among the Q&A sources get an observing
// decorator, so every search, fetch and version check they answer is recorded as an engine call.
// Built-in sources are left as they are (SPEC 17 Q12).
import {
  type ContextEngineService,
  createContextEngineService,
  DEFAULT_ENGINE_STATE_RULES,
  type RecordStorePort,
} from "@infra-plane/core";
import type { QaPorts } from "./qa-wiring.js";

/**
 * The Q&A ports with their engines observed and the engine service attached. Idempotent: ports
 * that already carry a service come back unchanged, so start-up and `createApp` may both call it.
 */
export const withEngines = (
  qa: QaPorts,
  deps: {
    readonly store: RecordStorePort;
    readonly clock: () => Date;
    readonly timeZone?: string;
    readonly limits?: { readonly unreachableAfter: number; readonly slowFraction: number };
  },
): QaPorts => {
  if (qa.engineService) return qa;
  const service: ContextEngineService = createContextEngineService({
    store: deps.store,
    clock: deps.clock,
    engines: qa.engines ?? [],
    searchDeadlineMs: qa.sourceDeadlineMs,
    ...(deps.limits ? { rules: { ...DEFAULT_ENGINE_STATE_RULES, ...deps.limits } } : {}),
    ...(deps.timeZone ? { timeZone: deps.timeZone } : {}),
  });
  return {
    ...qa,
    sources: qa.sources.map((s) => service.observe(s)),
    engineService: service,
  };
};
