import { agentRuntimeContract } from "@infra-plane/core/test/contract";
import { createOpenClawAgentRuntime } from "../src/index.js";
import { startFixture } from "./helpers.js";

agentRuntimeContract("openclaw", async () => {
  const h = await startFixture();
  const runtime = createOpenClawAgentRuntime(h.options);
  return {
    runtime,
    task: "Check vm-example-01",
    missingRef: "infra-plane-missing",
    cleanup: async () => {
      await runtime.close();
      await h.close();
    },
  };
});
