import { agentRuntimeContract } from "@infra-plane/core/test/contract";
import { createFakeAgentRuntime } from "../src/index.js";

agentRuntimeContract("fake", async () => ({
  runtime: createFakeAgentRuntime(),
  task: "Check vm-example-01",
  missingRef: "fake-run-999",
  cleanup: async () => undefined,
}));
