import { llmProviderContract } from "@infra-plane/core/test/contract";
import { createFakeLlm } from "../src/index.js";

llmProviderContract("fake", async () => {
  const port = createFakeLlm({
    answers: [
      { match: "NORMAL", deltas: ["Hello ", "world ", "[S1]."] },
      { match: "STALL", stall: true },
      { match: "LENGTH", deltas: ["Hello ", "world ", "[S1]."], stopReason: "length" },
      { match: "NODONE", deltas: ["Hello ", "world ", "[S1]."] },
      { match: "TRUNC", deltas: ["partial"], truncate: true },
    ],
  });
  const base = { purpose: "answer" as const, maxTokens: 100 };
  const msg = (content: string) => [{ role: "user" as const, content }];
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
    async cleanup() {},
  };
});
