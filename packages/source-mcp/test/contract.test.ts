import { contextSourceContract } from "@infra-plane/core/test/contract";
import { createFakeMcpServer } from "../src/fake.js";
import { createMcpSource } from "../src/index.js";

contextSourceContract("source-mcp over the fake notes server", async () => {
  const fake = createFakeMcpServer();
  const port = createMcpSource({
    name: "notes",
    personal: true,
    transport: () => fake.transport(),
  });
  return {
    port,
    query: "maintenance spare disk",
    unknownId: "no-such-note",
    makeSlow: () => fake.setSlow(true),
    cleanup: () => fake.close(),
  };
});
