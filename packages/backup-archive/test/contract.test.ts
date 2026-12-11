import { backupSourceContract } from "@infra-plane/core/test/contract";
import { createArchiveBackupSource } from "../src/index.js";
import { fingerprint, OLD, put, removeRoot, sha, tempRoot } from "./support.js";

backupSourceContract("backup-archive over a temp directory", async () => {
  const root = await tempRoot();
  const good = "good archive bytes";
  await put(root, "db", "db-1.tar", good);
  await put(root, "db", "db-2.tar", "tampered bytes", { sidecar: `${sha("other")}  db-2.tar\n` });
  await put(root, "cache", "cache-1.tar", "no sidecar here", { sidecar: null });
  await put(root, "cache", "cache-2.tar", "being written", { mtime: new Date() });
  return {
    source: createArchiveBackupSource({ name: "archive", root }),
    fixtures: {
      verified: { id: "db/db-1.tar", subject: "service:db", sizeBytes: good.length, at: OLD },
      mismatch: { id: "db/db-2.tar", subject: "service:db", sizeBytes: 14, at: OLD },
      noSidecar: { id: "cache/cache-1.tar", subject: "service:cache" },
      inProgress: { id: "cache/cache-2.tar", subject: "service:cache" },
    },
    unreachable: () => createArchiveBackupSource({ name: "dead", root: `${root}/missing` }),
    snapshot: () => fingerprint(root),
    cleanup: () => removeRoot(root),
  };
});
