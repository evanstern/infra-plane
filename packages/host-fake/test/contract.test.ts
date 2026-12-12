import { hostFactsContract } from "@infra-plane/core/test/contract";
import { createDemoHostFacts } from "../src/index.js";

hostFactsContract("host-fake", async () => ({
  port: createDemoHostFacts(),
  good: { entity: "vm:9001" },
  failing: { target: { entity: "vm:9004" }, word: "unreachable" },
  cleanup: async () => {},
}));
