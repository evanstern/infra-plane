import { memoryContract } from "@infra-plane/core/test/contract";
import { createFakeMemory } from "../src/index.js";

memoryContract("memory-fake", async () => ({
  port: createFakeMemory(),
  async cleanup() {},
}));
