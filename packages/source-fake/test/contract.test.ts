import { contextSourceContract } from "@infra-plane/core/test/contract";
import { createFakeSource } from "../src/index.js";

const items = [
  {
    id: "doc-1",
    title: "Backup policy",
    content: "Nightly backups run at two. Backups are kept for 30 days.",
  },
  { id: "doc-2", title: "Backup restore", content: "Restore a backup from the snapshot store." },
];

contextSourceContract("fake (versioned)", async () => {
  const port = createFakeSource({ name: "docs-a", items });
  return {
    port,
    query: "backup",
    unknownId: "nope",
    makeSlow: () => port.setSlow(true),
    async cleanup() {},
  };
});

contextSourceContract("fake (no version support)", async () => {
  const port = createFakeSource({ name: "docs-b", items, currentVersion: false });
  return {
    port,
    query: "backup",
    unknownId: "nope",
    makeSlow: () => port.setSlow(true),
    async cleanup() {},
  };
});

contextSourceContract("fake (live)", async () => {
  const port = createFakeSource({ name: "live-a", kind: "live", items });
  return {
    port,
    query: "backup",
    unknownId: "nope",
    makeSlow: () => port.setSlow(true),
    async cleanup() {},
  };
});
