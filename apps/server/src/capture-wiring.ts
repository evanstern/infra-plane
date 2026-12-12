// Knowledge capture wiring (spec 072 D6): the ports the capture operations write through. The core
// sees only `KnowledgeStorePort` and `ForgeChangePort` (ADR-0005); the adapters are built here.
// A capture kind whose port is absent is unavailable: its operation refuses and the web hides it.
// `IP_FAKE_SOURCE=true` (the demo) wires the fake store and the fake forge change side, with the
// demo repository `example/infra` holding a demo runbook file.
import type { ForgeChangeConfig, KnowledgeStorePort } from "@infra-plane/core";
import { createDemoForgeChange } from "@infra-plane/forge-fake";
import { createGithubChange } from "@infra-plane/forge-github";
import { createAkashicKnowledgeStore } from "@infra-plane/knowledge-akashic";
import { createFakeKnowledgeStore } from "@infra-plane/knowledge-fake";
import type { Config } from "./config.js";

export interface CaptureServices {
  readonly knowledgeStore?: KnowledgeStorePort;
  readonly forgeChange?: ForgeChangeConfig;
}

/** The knowledge store of the configuration: Akashic, or the demo's in-memory one. */
export const buildKnowledgeStore = (config: Config): KnowledgeStorePort | undefined => {
  if (config.knowledge?.store === "akashic" && config.akashic) {
    return createAkashicKnowledgeStore({
      url: config.akashic.url,
      ...(config.akashic.token === undefined ? {} : { token: config.akashic.token }),
    });
  }
  if (config.knowledge?.store === "fake" || (config.knowledge === null && config.fakeSource)) {
    return createFakeKnowledgeStore();
  }
  return undefined;
};

/** The runbook-change side: the GitHub adapter over IP_CHANGE_REPOS, or the demo forge. */
export const buildForgeChange = (config: Config): ForgeChangeConfig | undefined => {
  if (config.change) {
    return {
      port: createGithubChange({ baseUrl: config.change.apiUrl, token: config.change.token }),
      repos: config.change.repos,
    };
  }
  if (config.fakeSource) {
    const forge = createDemoForgeChange();
    return { port: forge, repos: ["example/infra"] };
  }
  return undefined;
};

export const buildCaptureServices = (config: Config): CaptureServices => {
  const knowledgeStore = buildKnowledgeStore(config);
  const forgeChange = buildForgeChange(config);
  return {
    ...(knowledgeStore ? { knowledgeStore } : {}),
    ...(forgeChange ? { forgeChange } : {}),
  };
};
