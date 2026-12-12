import { hostActionsContract, hostFactsContract } from "@infra-plane/core/test/contract";
import { createDemoHostActions, createDemoHostFacts } from "../src/index.js";

hostFactsContract("host-fake", async () => ({
  port: createDemoHostFacts(),
  good: { entity: "vm:9001" },
  failing: { target: { entity: "vm:9004" }, word: "unreachable" },
  cleanup: async () => {},
}));

hostActionsContract("host-fake", async () => ({
  port: createDemoHostActions({ facts: createDemoHostFacts() }),
  good: { entity: "vm:9001" },
  failing: { target: { entity: "vm:9004" }, word: "unreachable" },
  cleanup: async () => {},
}));
