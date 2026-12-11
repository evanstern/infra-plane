import type { BackupState } from "@infra-plane/core";
import { contextSourceContract } from "@infra-plane/core/test/contract";
import { createBackupsSource } from "../src/index.js";
import { makeState } from "./support.js";

contextSourceContract("source-backups over a BackupService view", async () => {
  let slow = false;
  const reader = {
    state: (): BackupState | Promise<BackupState> => {
      if (!slow) return makeState();
      const never = new Promise<BackupState>((resolve) => {
        const t = setTimeout(() => resolve(makeState()), 60_000);
        t.unref();
      });
      return never;
    },
  };
  return {
    port: createBackupsSource(reader, { uiBaseUrl: "https://ui.example.internal" }),
    query: "backup status of demo-db and demo-web",
    unknownId: "backup/vm/424242",
    makeSlow: () => {
      slow = true;
    },
    async cleanup() {},
  };
});
