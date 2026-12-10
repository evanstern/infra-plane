import { llmProviderContract } from "@infra-plane/core/test/contract";
import { createOpenAiLlm } from "../src/index.js";
import { startStub } from "./stub.js";

const msg = (content: string) => [{ role: "user" as const, content }];
const base = { purpose: "answer" as const, maxTokens: 100 };

llmProviderContract("openai (recorded SSE fixtures)", async () => {
  const stub = await startStub();
  const port = createOpenAiLlm({ baseUrl: stub.baseUrl, apiKey: "test-key", model: "model-a" });
  return {
    port,
    requests: {
      normal: { ...base, messages: msg("NORMAL"), deadline: new Date(Date.now() + 60_000) },
      expectedDeltas: ["Hello ", "world ", "[S1]."],
      expectedText: "Hello world [S1].",
      stalled: () => ({ ...base, messages: msg("STALL"), deadline: new Date(Date.now() + 100) }),
      lengthCut: { ...base, messages: msg("LENGTH"), deadline: new Date(Date.now() + 60_000) },
      finishedWithoutDone: {
        ...base,
        messages: msg("NODONE"),
        deadline: new Date(Date.now() + 60_000),
      },
      truncated: { ...base, messages: msg("TRUNC"), deadline: new Date(Date.now() + 60_000) },
    },
    cleanup: () => stub.close(),
  };
});
