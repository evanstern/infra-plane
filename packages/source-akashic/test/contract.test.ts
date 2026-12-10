import { contextSourceContract } from "@infra-plane/core/test/contract";
import { createAkashicSource } from "../src/index.js";
import { startReplay } from "./server.js";

contextSourceContract("source-akashic over recorded responses", async () => {
  const replay = await startReplay();
  const port = createAkashicSource({ transport: () => replay.transport() });
  return {
    port,
    query: "backup",
    unknownId: "99999999-0000-4000-8000-000000000999",
    makeSlow: () => replay.setSlow(true),
    cleanup: () => replay.close(),
  };
});
