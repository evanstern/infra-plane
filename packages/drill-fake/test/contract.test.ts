import { drillTargetContract } from "@infra-plane/core/test/contract";
import { createFakeDrillTarget, FAKE_DRILL_BACKUPS } from "../src/index.js";

drillTargetContract("drill-fake", async () => ({
  port: createFakeDrillTarget({ foreign: ["9002"] }),
  backup: {
    kind: "hypervisor-vm",
    id: FAKE_DRILL_BACKUPS.passes,
    vmid: 9001,
    node: "node-a",
    storage: "backups",
  },
  passingFile: { path: "/etc/app/app.conf" },
  passingExec: [
    { kind: "database", engine: "postgres", query: "select count(*) from orders" },
    { kind: "http", url: "http://localhost:8080/health", bodyMatches: "ok" },
  ],
  failingExec: { kind: "command", argv: ["systemctl", "is-active", "backup-agent"], retrySec: 0 },
  outside: { id: "100", label: "outside" },
  unmarked: { id: "9002", label: "foreign" },
  cleanup: async () => {},
}));
