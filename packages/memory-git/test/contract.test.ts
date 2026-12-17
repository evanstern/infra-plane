import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryContract } from "@infra-plane/core/test/contract";
import { createGitMemory } from "../src/index.js";

memoryContract("memory-git", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ip-memory-"));
  const port = createGitMemory({ dir });
  await port.init();
  return {
    port,
    async cleanup() {
      await rm(dir, { recursive: true, force: true });
    },
  };
});
