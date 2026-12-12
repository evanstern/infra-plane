// Agent-runtime wiring (spec 052, 079): builds the runtimes and run services over the adapters this
// deployment offers, by configured kind. The core sees only AgentRuntimePort. Hermes is registered
// below and always offered (added in Settings); `fake`, `paperclip` and `openclaw` are offered only
// when IP_AGENT_RUNTIME names them, and the selected one is also configured at start-up so a
// deployment has a runtime without a Settings step.
// A runtime's own API key is read by the name its record holds (for a configured runtime, from the
// configuration, which also reads `_FILE` secrets); nothing here logs it.
import { createFakeAgentRuntime } from "@infra-plane/agent-runtime-fake";
import { createHermesAgentRuntime } from "@infra-plane/agent-runtime-hermes";
import { createOpenClawAgentRuntime } from "@infra-plane/agent-runtime-openclaw";
import {
  createPaperclipAgentRuntime,
  createPaperclipFixture,
} from "@infra-plane/agent-runtime-paperclip";
import {
  type AgentKeyService,
  type AgentRunService,
  type AgentRuntimeFactory,
  type AgentRuntimeService,
  createAgentRunService,
  createAgentRuntimeService,
  createRunFollower,
  type Gate,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  type RecordStorePort,
  type RunFollower,
  resolveKeyToolSet,
  roleOf,
  toolSetForRole,
} from "@infra-plane/core";
import type { Config, Env } from "./config.js";

export interface AgentWiringDeps {
  readonly config: Config;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly gate: Pick<Gate, "getPlan" | "planChange">;
  readonly agentKeys: Pick<AgentKeyService, "create" | "revoke">;
  /** Where API-key variable names are resolved. Default: process.env. */
  readonly env?: Env;
}

/**
 * The services operations run on, for the demo agent's tool calls. The app builds them after the
 * agent services, so createApp binds them once they exist; the scripted agent reads them only when
 * a run is polled, long after that.
 */
export interface OperationsBinding {
  bind(services: () => OperationServices): void;
}

export interface AgentServices {
  readonly agentRuntimes: AgentRuntimeService;
  readonly agentRuns: AgentRunService;
  readonly operations: OperationsBinding;
}

const factoriesFor = (
  deps: AgentWiringDeps,
  operations: () => OperationServices,
): Record<string, AgentRuntimeFactory> => {
  const selected = deps.config.agentRuntime;
  const factories: Record<string, AgentRuntimeFactory> = {
    // The record holds the base URL; the service has already read the key by its configured name.
    hermes: ({ record, apiKey }) => {
      if (!record.baseUrl) throw new Error("a hermes runtime needs a base URL");
      return createHermesAgentRuntime({ baseUrl: record.baseUrl, apiKey });
    },
  };
  if (selected?.kind === "paperclip") {
    factories.paperclip = ({ record, apiKey }) => {
      if (!record.baseUrl || apiKey === undefined)
        throw new Error("a paperclip runtime needs a URL and key");
      return createPaperclipAgentRuntime({
        baseUrl: record.baseUrl,
        apiKey,
        company: selected.company,
        project: selected.project,
        agent: selected.agent,
      });
    };
  }
  if (selected?.kind === "openclaw") {
    factories.openclaw = ({ record, apiKey }) => {
      if (!record.baseUrl || apiKey === undefined)
        throw new Error("an openclaw runtime needs a URL and token");
      return createOpenClawAgentRuntime({
        url: record.baseUrl,
        token: apiKey,
        agent: selected.agent,
      });
    };
  }
  if (selected?.kind === "fake") {
    factories.fake = ({ record }) =>
      createFakeAgentRuntime({
        clock: deps.clock,
        // The demo's agent proposes a plan the way a real one does: through the gate, as the
        // runtime's own agent key. It can propose; only an operator can approve (ADR-0009).
        defaultScript: "plan",
        // The scripted agent's tool calls go through the same operations an MCP client reaches,
        // as the runtime's own key and with its tool set, so they are audited and bounded alike.
        ...{
          callTool: async ({
            name,
            arguments: args,
          }: {
            name: string;
            arguments: Record<string, unknown>;
          }) => {
            const services = operations();
            const { registry } = resolveKeyToolSet(
              operationRegistry,
              toolSetForRole(roleOf(record)),
              portFeatures(services),
            );
            const out = await invokeOperation(registry, name, args, {
              services,
              actor: { kind: "agent", keyId: record.keyId },
              surface: "mcp",
              caller: { keyId: record.keyId, keyName: `runtime: ${record.name}` },
            });
            if (out.kind === "ok") return out.value;
            if (out.kind === "refused") throw new Error(out.detail);
            if (out.kind === "failed") throw new Error(out.reason);
            throw new Error(out.kind);
          },
        },
        proposePlan: async ({ arguments: args }) => {
          const { action, vmid, params } = args as {
            action: string;
            vmid?: number;
            params?: Record<string, unknown>;
          };
          const plan = await deps.gate.planChange(
            { actor: { kind: "agent", keyId: record.keyId }, surface: "mcp" },
            { action, ...(vmid !== undefined ? { vmid } : {}), params: params ?? {} },
          );
          return plan.id;
        },
      });
  }
  return factories;
};

/** The key variable of a configured runtime, from the loaded configuration (it reads `_FILE` too). */
const configuredSecret = (config: Config, name: string): string | undefined => {
  const c = config.agentRuntime;
  if (c?.kind === "paperclip" && name === PAPERCLIP_KEY_VAR) return c.apiKey;
  if (c?.kind === "openclaw" && name === OPENCLAW_TOKEN_VAR) return c.token;
  return undefined;
};

const PAPERCLIP_KEY_VAR = "IP_PAPERCLIP_API_KEY";
const OPENCLAW_TOKEN_VAR = "IP_OPENCLAW_TOKEN";

export const buildAgentServices = (deps: AgentWiringDeps): AgentServices => {
  const env = deps.env ?? process.env;
  let bound: (() => OperationServices) | null = null;
  const operations: OperationsBinding = {
    bind: (services) => {
      bound = services;
    },
  };
  const agentRuntimes = createAgentRuntimeService({
    store: deps.store,
    agentKeys: deps.agentKeys,
    factories: factoriesFor(deps, () => {
      if (!bound) throw new Error("the operation services are not ready");
      return bound();
    }),
    env: (name) => configuredSecret(deps.config, name) ?? env[name],
    clock: deps.clock,
  });
  const agentRuns = createAgentRunService({
    store: deps.store,
    runtimes: agentRuntimes,
    plans: deps.gate,
    clock: deps.clock,
  });
  return { agentRuntimes, agentRuns, operations };
};

/** The configured runtime (IP_AGENT_RUNTIME), added once. No-op when none is selected. */
export const ensureConfiguredAgentRuntime = async (
  config: Config,
  services: Pick<AgentServices, "agentRuntimes">,
): Promise<void> => {
  const c = config.agentRuntime;
  if (c?.kind === "paperclip") {
    await services.agentRuntimes.ensure("system", {
      name: "paperclip",
      kind: "paperclip",
      baseUrl: c.url,
      apiKeyEnv: PAPERCLIP_KEY_VAR,
    });
  }
  if (c?.kind === "openclaw") {
    await services.agentRuntimes.ensure("system", {
      name: "openclaw",
      kind: "openclaw",
      // The record holds an http(s) address; the adapter speaks ws(s) to the same one.
      baseUrl: c.url.replace(/^ws/i, "http"),
      apiKeyEnv: OPENCLAW_TOKEN_VAR,
    });
  }
  if (config.agentRuntime?.kind === "fake") {
    await services.agentRuntimes.ensure("system", { name: "demo-agent", kind: "fake" });
    // The investigator's key carries the investigator tool set (spec 053 D1).
    await services.agentRuntimes.ensure("system", {
      name: "demo-investigator",
      kind: "fake",
      role: "investigator",
    });
  }
};

export const buildRunFollower = (
  config: Config,
  services: Pick<AgentServices, "agentRuns">,
): RunFollower =>
  createRunFollower({
    runs: services.agentRuns,
    intervalMs: config.agentPollSeconds * 1000,
    onError: (err) =>
      console.error(`agent run follower: ${err instanceof Error ? err.message : "failed"}`),
  });

/**
 * Demo only (IP_PAPERCLIP_FIXTURE_PORT): the package's fixture Paperclip on a loopback port, so the
 * e2e stack can select Paperclip with no second container (spec 079 D5). Null when not asked for.
 */
export const startPaperclipFixture = async (
  config: Config,
): Promise<{ readonly port: number; close(): Promise<void> } | null> => {
  const c = config.agentRuntime;
  if (c?.kind !== "paperclip" || c.fixturePort === null) return null;
  const fixture = createPaperclipFixture({ apiKey: c.apiKey, company: c.company });
  const { port } = await fixture.listen(c.fixturePort, "127.0.0.1");
  return { port, close: () => fixture.close() };
};
