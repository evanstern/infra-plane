import { drillTargetContract } from "@infra-plane/core/test/contract";
import { createFakeArchiveDrill, FAKE_ARCHIVE_FILES } from "../src/index.js";

drillTargetContract("drill-archive-fake", async () => ({
  port: createFakeArchiveDrill({ foreign: ["drill-foreign"] }),
  backup: {
    kind: "archive",
    id: `photos/${FAKE_ARCHIVE_FILES.passes}`,
    service: "photos",
    file: FAKE_ARCHIVE_FILES.passes,
    sizeBytes: 1000,
    sha256: "a".repeat(64),
  },
  baseChecks: [{ kind: "unpack" }],
  boundedPool: false,
  passingFile: { path: "/etc/app/app.conf" },
  passingExec: [{ kind: "command", argv: ["ls", "data"] }],
  failingExec: { kind: "command", argv: ["false"], retrySec: 0 },
  outside: { id: "../escape", label: "outside" },
  unmarked: { id: "drill-foreign", label: "foreign" },
  cleanup: async () => {},
}));
