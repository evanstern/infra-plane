// Cited Q&A wiring (TASK-13, T019): picks the LLM adapter and the context sources from
// configuration. The core sees only the two ports (ADR-0005, ADR-0006, ADR-0015).
//
// `QaAdapterFactories` is the typed seam. `realQaFactories` plugs in the real adapters
// (llm-openai, source-akashic, source-hypervisor) and is the default. An omitted factory falls
// back to the scripted fake, and `IP_LLM_KIND=fake` always selects the fake model.
import type { ContextSourcePort, HypervisorPort, LlmProviderPort } from "@infra-plane/core";
import { createDemoLlm, createFakeLlm } from "@infra-plane/llm-fake";
import { createOpenAiLlm } from "@infra-plane/llm-openai";
import { createAkashicSource } from "@infra-plane/source-akashic";
import {
  createFakeSource,
  DEMO_CORPUS,
  DEMO_SOURCE_NAME,
  type FakeSource,
} from "@infra-plane/source-fake";
import { createHypervisorSource } from "@infra-plane/source-hypervisor";
import type { Config } from "./config.js";

export type OpenAiLlmConfig = Extract<NonNullable<Config["llm"]>, { kind: "openai" }>;
export type AkashicSourceConfig = NonNullable<Config["akashic"]>;

/** Factories for the real adapters. Each is optional until its package exists. */
export interface QaAdapterFactories {
  llmOpenai?: (config: OpenAiLlmConfig) => LlmProviderPort;
  sourceAkashic?: (config: AkashicSourceConfig, deadlineMs: number) => ContextSourcePort;
  sourceHypervisor?: (
    hypervisor: HypervisorPort,
    options: { readonly uiBaseUrl: string },
  ) => ContextSourcePort;
}

/** The real adapters, selected by configuration. */
export const realQaFactories: QaAdapterFactories = {
  llmOpenai: (c) =>
    createOpenAiLlm({
      baseUrl: c.url,
      apiKey: c.apiKey,
      model: c.model,
      judgeModel: c.judgeModel,
    }),
  sourceAkashic: (c) =>
    createAkashicSource({ name: AKASHIC_SOURCE_NAME, url: c.url, token: c.token }),
  sourceHypervisor: (hv, o) =>
    createHypervisorSource(hv, { name: LIVE_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
};

export interface QaPorts {
  /** Null when no model is configured: the Q&A surface answers "model unavailable". */
  readonly llm: LlmProviderPort | null;
  /** Akashic (when configured) then the live-state source, which is always present. */
  readonly sources: readonly ContextSourcePort[];
  readonly sourceDeadlineMs: number;
  readonly maxTurns: number;
  /** Token budget for each level-3 judge call. */
  readonly judgeMaxTokens: number;
  /** Demo only: the scripted document source, for its control port. Absent otherwise. */
  readonly fakeSource?: FakeSource;
}

export const AKASHIC_SOURCE_NAME = "akashic";
export const LIVE_SOURCE_NAME = "hypervisor";

export const buildQaPorts = (
  config: Config,
  hypervisor: HypervisorPort,
  factories: QaAdapterFactories = realQaFactories,
): QaPorts => {
  let llm: LlmProviderPort | null = null;
  if (config.llm?.kind === "fake") llm = createDemoLlm();
  if (config.llm?.kind === "openai") {
    llm = factories.llmOpenai ? factories.llmOpenai(config.llm) : createFakeLlm();
  }

  const sources: ContextSourcePort[] = [];
  let fakeSource: FakeSource | undefined;
  if (config.fakeSource) {
    // Demo only: a scripted document source stands in for Akashic (IP_FAKE_SOURCE).
    fakeSource = createFakeSource({ name: DEMO_SOURCE_NAME, kind: "document", items: DEMO_CORPUS });
    sources.push(fakeSource);
  } else if (config.akashic) {
    sources.push(
      factories.sourceAkashic
        ? factories.sourceAkashic(config.akashic, config.sourceDeadlineMs)
        : createFakeSource({ name: AKASHIC_SOURCE_NAME, kind: "document" }),
    );
  }
  // The hypervisor connection is always configured, so the live-state source is always on.
  sources.push(
    factories.sourceHypervisor
      ? factories.sourceHypervisor(hypervisor, { uiBaseUrl: config.publicUrl })
      : createFakeSource({ name: LIVE_SOURCE_NAME, kind: "live" }),
  );

  return {
    llm,
    sources,
    sourceDeadlineMs: config.sourceDeadlineMs,
    maxTurns: config.qaMaxTurns,
    judgeMaxTokens: config.qaJudgeMaxTokens,
    ...(fakeSource ? { fakeSource } : {}),
  };
};
