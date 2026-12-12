// The history source (spec 070 D5): commits and pull requests of the configured repositories, as a
// context source named `history`. The core sees only `ForgeHistoryPort` (ADR-0005); the GitHub
// adapter is built here. `IP_FAKE_SOURCE=true` serves the demo commits and pull requests instead.
import { type ContextSourcePort, createHistorySource } from "@infra-plane/core";
import { createFakeForge, DEMO_FORGE_REPO } from "@infra-plane/forge-fake";
import { createGithubForge } from "@infra-plane/forge-github";
import type { Config } from "./config.js";

export type HistorySourceConfig = NonNullable<Config["history"]>;

/** The real history source: the GitHub adapter over the configured repositories. */
export const realHistorySource = (config: HistorySourceConfig): ContextSourcePort =>
  createHistorySource({
    forge: createGithubForge({ baseUrl: config.apiUrl, token: config.token }),
    repos: config.repos,
  });

/** The demo history source: the demo pull requests and commits of the placeholder repository. */
export const fakeHistorySource = (): ContextSourcePort =>
  createHistorySource({ forge: createFakeForge(), repos: [DEMO_FORGE_REPO] });
