// MCP auth gateway wiring (spec 077, ADR-0070; spec 171): builds the upstream registry, the
// caller-auth adapter and the relay from the gateway package. The core sees only its two ports. The baseline is the config file's entries (or the
// demo's single upstream); app records layer over it (ADR-0043). With `IP_MCP_UPSTREAMS=fake` every
// transport is served by the in-process fake, so nothing leaves the process; otherwise the
// Streamable HTTP adapter serves `http`. Header values are read from the environment by the core at
// the moment of a call and never pass through this file.

import type { McpBundleFileEntry, McpUpstreamFileEntry } from "@infra-plane/contracts";
import type { AgentKeyService, RecordStorePort } from "@infra-plane/core";
import { createKeycloakDelegation } from "@infra-plane/delegation-keycloak";
import { createSelfIssuedDelegation } from "@infra-plane/delegation-self-issued";
import { createOpenAiEmbed } from "@infra-plane/embed-openai";
import {
  bundleLimitStatus,
  createBuiltInHooks,
  createDelegationBroker,
  createEmbeddingsSearch,
  createFakeDelegation,
  createFakeSearch,
  createGateway,
  createGatewayBundles,
  createGatewayUpstreams,
  createLexicalSearch,
  createRateLimiter,
  createTaskBindings,
  type DelegationPort,
  type GatewayAuditPort,
  type GatewayGuardPort,
  type GatewayHookPort,
  type GatewayPolicyPort,
  type GatewayService,
  limitFromRate,
  type McpUpstreamPort,
  type SubjectTokenPort,
  type ToolSearchProvider,
  upstreamLimitStatus,
} from "@infra-plane/gateway";
import { createHttpHook } from "@infra-plane/hook-http";
import {
  createFakeMcpUpstream,
  DEMO_URL,
  type FakeMcpUpstream,
} from "@infra-plane/mcp-upstream-fake";
import { createHttpMcpUpstream } from "@infra-plane/mcp-upstream-http";
import type { Config, Env } from "./config.js";
import { createAgentKeyCallerAuth } from "./gateway-caller-auth.js";
import { buildCallerAuth, buildResourceUrls } from "./gateway-oauth.js";

export interface GatewayWiringOptions {
  readonly clock: () => Date;
  readonly store: RecordStorePort;
  readonly audit: GatewayAuditPort;
  readonly agentKeys: AgentKeyService;
  /** Decides pass-through calls and filters lists for HTTP callers (spec 172); absent: allow. */
  readonly policy?: GatewayPolicyPort;
  /**
   * Screens each relayed tool result (spec 173 D6) and the text of an upstream's input requests
   * (spec 175 D5); absent: nothing is screened.
   */
  readonly guard?: GatewayGuardPort;
  /** A demo upstream built by start-up (so its control port and the app share one); else built here. */
  readonly fake?: FakeMcpUpstream;
  /** Where header variables are read from. Default: process.env. */
  readonly env?: Env;
  /** The fetch the OAuth adapter reads discovery and keys with; default: the global one. */
  readonly oauthFetch?: typeof fetch;
  /** The operator's own token for the Keycloak delegation adapter (spec 180 D7). */
  readonly subjectTokens?: SubjectTokenPort;
  /** The fetch the Keycloak adapter calls the token endpoint with; default: the global one. */
  readonly delegationFetch?: typeof fetch;
}

/** The demo's one baseline upstream: the in-process server, its three tools named and offered. */
export const DEMO_UPSTREAM: McpUpstreamFileEntry = {
  name: "demo",
  url: DEMO_URL,
  description: "The built-in demo MCP server (IP_MCP_UPSTREAMS=fake).",
  policy: "allowList",
  // restart_thing is allowed here so it can be offered as a `change` tool (spec 078 D10): an
  // offer needs the policy to allow the tool (D2). The policy still refuses any name not listed.
  allowTools: ["echo", "stats", "restart_thing"],
  offered: [
    { tool: "echo", effect: "read" },
    { tool: "stats", effect: "read" },
    { tool: "restart_thing", effect: "change" },
  ],
};

/** The hooks of the baseline file, in file order (spec 178 D3); none without a file. */
export const buildHooks = (
  config: Config,
  readEnv: (name: string) => string | undefined,
): GatewayHookPort[] => {
  const cfg = config.mcpUpstreams;
  if (cfg?.source !== "file") return [];
  return cfg.hooks.flatMap((entry) =>
    entry.adapter === "http"
      ? [createHttpHook(entry, { readEnv })]
      : createBuiltInHooks([entry], readEnv),
  );
};

/** The tool-search adapter the config asks for; undefined when search is off (spec 178 D2). */
export const buildToolSearch = (
  config: Config,
  readEnv: (name: string) => string | undefined,
): ToolSearchProvider | undefined => {
  const search = config.gatewaySearch;
  if (!search.enabled) return undefined;
  if (search.adapter === "fake") return createFakeSearch();
  if (search.adapter === "embeddings" && search.embed) {
    return createEmbeddingsSearch({
      embed: createOpenAiEmbed({
        url: search.embed.url,
        model: search.embed.model,
        ...(search.embed.keyEnv ? { keyEnv: search.embed.keyEnv } : {}),
        readEnv,
      }),
    });
  }
  return createLexicalSearch();
};

/** The delegation adapters the config turned on (spec 180 D3); none unless named. */
export const buildDelegationPorts = (
  config: Config,
  options: {
    readonly clock: () => Date;
    readonly readEnv?: (name: string) => string | undefined;
    /** The operator's own token for the Keycloak adapter (spec 180 D7); absent: none can be had. */
    readonly subjectTokens?: SubjectTokenPort;
    readonly fetch?: typeof fetch;
  },
): DelegationPort[] => {
  const ports: DelegationPort[] = [];
  const readEnv = options.readEnv ?? ((n: string) => process.env[n]);
  for (const name of config.delegation.adapters) {
    if (name === "fake") ports.push(createFakeDelegation({ clock: options.clock }));
    if (name === "keycloak" && config.delegation.keycloak) {
      const kc = config.delegation.keycloak;
      ports.push(
        createKeycloakDelegation({
          url: kc.url,
          clientId: kc.clientId,
          clientSecretEnv: kc.clientSecretEnv,
          mode: kc.mode,
          timeoutMs: kc.timeoutMs,
          agentClients: kc.agentClients,
          subjectTokens: options.subjectTokens ?? { subjectToken: async () => null },
          readEnv,
          clock: options.clock,
          ...(options.fetch ? { fetch: options.fetch } : {}),
        }),
      );
    }
    if (name === "self-issued" && config.delegation.selfIssued) {
      const si = config.delegation.selfIssued;
      const pem = si.keyEnv ? readEnv(si.keyEnv) : undefined;
      ports.push(
        createSelfIssuedDelegation({
          issuer: si.issuer,
          clock: options.clock,
          ...(pem ? { privateKeyPem: pem } : {}),
        }),
      );
    }
  }
  return ports;
};

export const buildGateway = (config: Config, options: GatewayWiringOptions): GatewayService => {
  const cfg = config.mcpUpstreams;
  const env = options.env ?? process.env;
  const readEnv = (name: string): string | undefined => env[name];
  let adapters: Record<string, McpUpstreamPort>;
  let fileEntries: readonly McpUpstreamFileEntry[] = [];
  let bundleEntries: readonly McpBundleFileEntry[] = [];
  let mode: "http" | "fake" = "http";
  if (cfg?.source === "fake") {
    const fake = options.fake ?? createFakeMcpUpstream();
    adapters = { http: fake, fake };
    fileEntries = [DEMO_UPSTREAM];
    mode = "fake";
  } else {
    adapters = { http: createHttpMcpUpstream() };
    if (cfg?.source === "file") {
      fileEntries = cfg.entries;
      bundleEntries = cfg.bundles;
    }
  }
  // Rate limits (spec 178 D4): buckets in this process; the registries read their fill for Settings.
  const limiter = createRateLimiter(options.clock);
  const limitDefaults = {
    perCaller: limitFromRate(config.gatewayLimits.perCaller),
    perUpstream: limitFromRate(config.gatewayLimits.perUpstream),
  };
  const delegationPorts = buildDelegationPorts(config, {
    clock: options.clock,
    readEnv,
    ...(options.subjectTokens ? { subjectTokens: options.subjectTokens } : {}),
    ...(options.delegationFetch ? { fetch: options.delegationFetch } : {}),
  });
  const delegation =
    delegationPorts.length > 0
      ? createDelegationBroker({ ports: delegationPorts, clock: options.clock })
      : undefined;
  const upstreams = createGatewayUpstreams({
    delegationAdapters: config.delegation.adapters,
    limitStatus: (name, own) => upstreamLimitStatus(limiter, name, own, limitDefaults),
    store: options.store,
    clock: options.clock,
    mode,
    fileEntries,
    adapters,
    readEnv,
  });
  const bundles = createGatewayBundles({
    store: options.store,
    clock: options.clock,
    fileEntries: bundleEntries,
    limitStatus: (name, own) => bundleLimitStatus(limiter, name, own),
    searchEnabled: config.gatewaySearch.enabled,
    upstreamExists: async (name) => (await upstreams.resolve(name)) !== null,
  });
  const toolSearch = buildToolSearch(config, readEnv);
  const hooks = buildHooks(config, readEnv);
  const resources = buildResourceUrls(config);
  return createGateway({
    callerAuth: buildCallerAuth(config, createAgentKeyCallerAuth(options.agentKeys), {
      clock: options.clock,
      ...(options.oauthFetch ? { fetch: options.oauthFetch } : {}),
    }),
    ...(resources ? { resources } : {}),
    ...(delegation ? { delegation } : {}),
    // An agent key acts for the operator who made it (spec 180 D7).
    subjectOf: async (actor) =>
      actor.kind === "agent"
        ? (await options.agentKeys.list()).find((k) => k.id === actor.keyId)?.createdBy
        : undefined,
    upstreams,
    bundles,
    adapters,
    audit: options.audit,
    ...(options.policy ? { policy: options.policy } : {}),
    ...(options.guard ? { guard: options.guard } : {}),
    limiter,
    limitDefaults,
    ...(toolSearch ? { toolSearch } : {}),
    ...(hooks.length > 0 ? { hooks } : {}),
    tasks: createTaskBindings(options.store, options.clock),
    clock: options.clock,
    readEnv,
    mode,
  });
};
