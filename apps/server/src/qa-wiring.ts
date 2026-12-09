// Cited Q&A wiring (TASK-13, T019): picks the LLM adapter and the context sources from
// configuration. The core sees only the two ports (ADR-0005, ADR-0006, ADR-0015).
//
// The real adapters (llm-openai, source-akashic, source-hypervisor) land in a later phase. Until
// then each configured kind falls back to the scripted fake. `QaAdapterFactories` is the typed
// seam: a real adapter package plugs in by supplying its factory, and nothing else here changes.
import type { ContextSourcePort, HypervisorPort, LlmProviderPort } from "@infra-plane/core";
import { createFakeLlm } from "@infra-plane/llm-fake";
import { createFakeSource } from "@infra-plane/source-fake";
import type { Config } from "./config.js";

export type OpenAiLlmConfig = Extract<NonNullable<Config["llm"]>, { kind: "openai" }>;
export type AkashicSourceConfig = NonNullable<Config["akashic"]>;

/** Factories for the real adapters. Each is optional until its package exists. */
export interface QaAdapterFactories {
  llmOpenai?: (config: OpenAiLlmConfig) => LlmProviderPort;
  sourceAkashic?: (config: AkashicSourceConfig, deadlineMs: number) => ContextSourcePort;
  sourceHypervisor?: (hypervisor: HypervisorPort) => ContextSourcePort;
}

export interface QaPorts {
  /** Null when no model is configured: the Q&A surface answers "model unavailable". */
  readonly llm: LlmProviderPort | null;
  /** Akashic (when configured) then the live-state source, which is always present. */
  readonly sources: readonly ContextSourcePort[];
  readonly sourceDeadlineMs: number;
  readonly maxTurns: number;
}

export const AKASHIC_SOURCE_NAME = "akashic";
export const LIVE_SOURCE_NAME = "hypervisor";

export const buildQaPorts = (
  config: Config,
  hypervisor: HypervisorPort,
  factories: QaAdapterFactories = {},
): QaPorts => {
  let llm: LlmProviderPort | null = null;
  if (config.llm?.kind === "fake") llm = createFakeLlm();
  if (config.llm?.kind === "openai") {
    llm = factories.llmOpenai ? factories.llmOpenai(config.llm) : createFakeLlm();
  }

  const sources: ContextSourcePort[] = [];
  if (config.akashic) {
    sources.push(
      factories.sourceAkashic
        ? factories.sourceAkashic(config.akashic, config.sourceDeadlineMs)
        : createFakeSource({ name: AKASHIC_SOURCE_NAME, kind: "document" }),
    );
  }
  // The hypervisor connection is always configured, so the live-state source is always on.
  sources.push(
    factories.sourceHypervisor
      ? factories.sourceHypervisor(hypervisor)
      : createFakeSource({ name: LIVE_SOURCE_NAME, kind: "live" }),
  );

  return {
    llm,
    sources,
    sourceDeadlineMs: config.sourceDeadlineMs,
    maxTurns: config.qaMaxTurns,
  };
};
