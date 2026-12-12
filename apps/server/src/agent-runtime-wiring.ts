// Agent-runtime wiring (spec 052): builds the runtimes and run services over the adapters this
// deployment offers, by configured kind. The core sees only AgentRuntimePort. Real adapters are
// added here as they land (Hermes: registered below, always offered); `fake` is offered only when IP_AGENT_RUNTIME=fake,
// and is then also configured at start-up so the demo has a runtime without a Settings step.
// A runtime's own API key is read by the name its record holds; nothing here logs it.
import { createFakeAgentRuntime } from "@infra-plane/agent-runtime-fake";
import { createHermesAgentRuntime } from "@infra-plane/agent-runtime-hermes";
import {
  type AgentKeyService,
  type AgentRunService,
  type AgentRuntimeFactory,
  type AgentRuntimeService,
  createAgentRunService,
  createAgentRuntimeService,
  createRunFollower,
  type Gate,
  type RecordStorePort,
  type RunFollower,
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

export interface AgentServices {
  readonly agentRuntimes: AgentRuntimeService;
  readonly agentRuns: AgentRunService;
}

const factoriesFor = (deps: AgentWiringDeps): Record<string, AgentRuntimeFactory> => {
  const factories: Record<string, AgentRuntimeFactory> = {
    // The record holds the base URL; the service has already read the key by its configured name.
    hermes: ({ record, apiKey }) => {
      if (!record.baseUrl) throw new Error("a hermes runtime needs a base URL");
      return createHermesAgentRuntime({ baseUrl: record.baseUrl, apiKey });
    },
  };
  if (deps.config.agentRuntime?.kind === "fake") {
    factories.fake = ({ record }) =>
      createFakeAgentRuntime({
        clock: deps.clock,
        // The demo's agent proposes a plan the way a real one does: through the gate, as the
        // runtime's own agent key. It can propose; only an operator can approve (ADR-0009).
        defaultScript: "plan",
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

export const buildAgentServices = (deps: AgentWiringDeps): AgentServices => {
  const env = deps.env ?? process.env;
  const agentRuntimes = createAgentRuntimeService({
    store: deps.store,
    agentKeys: deps.agentKeys,
    factories: factoriesFor(deps),
    env: (name) => env[name],
    clock: deps.clock,
  });
  const agentRuns = createAgentRunService({
    store: deps.store,
    runtimes: agentRuntimes,
    plans: deps.gate,
    clock: deps.clock,
  });
  return { agentRuntimes, agentRuns };
};

/** The configured runtime of the demo (IP_AGENT_RUNTIME=fake), added once. No-op otherwise. */
export const ensureConfiguredAgentRuntime = async (
  config: Config,
  services: Pick<AgentServices, "agentRuntimes">,
): Promise<void> => {
  if (config.agentRuntime?.kind === "fake") {
    await services.agentRuntimes.ensure("system", { name: "demo-agent", kind: "fake" });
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
