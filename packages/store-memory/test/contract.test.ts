import { recordStoreContract } from "@infra-plane/core/test/contract";
import { createMemoryStore } from "../src/index.js";

recordStoreContract("memory", async () => ({
  store: createMemoryStore(),
  cleanup: async () => undefined,
}));
