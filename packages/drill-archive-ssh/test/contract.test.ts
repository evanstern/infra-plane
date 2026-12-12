import { createHash } from "node:crypto";
import { drillTargetContract } from "@infra-plane/core/test/contract";
import { createArchiveSshDrillTarget } from "../src/index.js";
import { createSimHost } from "./fixtures/sim-host.js";

const BASE = "/var/tmp/infra-plane-drills";
const BODY = Buffer.from("archive bytes");
const SHA = createHash("sha256").update(BODY).digest("hex");

drillTargetContract("drill-archive-ssh (simulated host)", async () => {
  const host = createSimHost({
    base: BASE,
    listing: "-rw-r--r-- app/app 3 2026-12-01 10:00 etc/app/app.conf",
    tree: { "etc/app/app.conf": "x" },
    unmarked: ["drill-foreign"],
  });
  const port = createArchiveSshDrillTarget({
    host: "vm:9001",
    base: BASE,
    hosts: [
      {
        entity: "vm:9001",
        address: "drill.example.internal",
        port: 22,
        user: "ip-drill",
        privateKey: "KEY",
        knownHosts: ["x"],
      },
    ],
    archives: {
      describe: async () => ({ sizeBytes: BODY.length, sha256: SHA }),
      open: async function* () {
        yield BODY;
      },
    },
    exec: async (req) => {
      const chunks: Buffer[] = [];
      if (typeof req.stdin === "string") chunks.push(Buffer.from(req.stdin));
      else if (req.stdin !== null) for await (const c of req.stdin) chunks.push(Buffer.from(c));
      return host.run(req.command, Buffer.concat(chunks));
    },
  });
  return {
    port,
    backup: {
      kind: "archive",
      id: "photos/a.tar.gz",
      service: "photos",
      file: "a.tar.gz",
      sizeBytes: BODY.length,
      sha256: SHA,
    },
    baseChecks: [{ kind: "unpack" }],
    boundedPool: false,
    passingFile: { path: "/etc/app/app.conf" },
    passingExec: [{ kind: "command", argv: ["ls", "data"] }],
    failingExec: { kind: "command", argv: ["false"], retrySec: 0 },
    outside: { id: "../escape", label: "outside" },
    unmarked: { id: "drill-foreign", label: "foreign" },
    cleanup: async () => {},
  };
});
