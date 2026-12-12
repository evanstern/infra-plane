import { agentRuntimeContract } from "@infra-plane/core/test/contract";
import { createHermesAgentRuntime } from "../src/index.js";
import { BASE, createFakeHermes } from "./helpers.js";

agentRuntimeContract("hermes", async () => {
  const backend = createFakeHermes();
  return {
    runtime: createHermesAgentRuntime({ baseUrl: BASE, apiKey: "test-key", fetch: backend.fetch }),
    task: "Check vm-example-01",
    missingRef: "run_missing",
    cleanup: async () => undefined,
  };
});
