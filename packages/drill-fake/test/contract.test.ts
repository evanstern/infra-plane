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
  outside: { id: "100", label: "outside" },
  unmarked: { id: "9002", label: "foreign" },
  cleanup: async () => {},
}));
