import { agentRuntimeContract } from "@infra-plane/core/test/contract";
import { createPaperclipAgentRuntime } from "../src/index.js";
import { startFixture } from "./helpers.js";

agentRuntimeContract("paperclip", async () => {
  const h = await startFixture();
  return {
    runtime: createPaperclipAgentRuntime(h.options),
    task: "Check vm-example-01",
    missingRef: "issue-missing",
    cleanup: () => h.close(),
  };
});
