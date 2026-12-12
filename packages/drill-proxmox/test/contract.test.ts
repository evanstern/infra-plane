import { drillTargetContract } from "@infra-plane/core/test/contract";
import { createProxmoxDrillTarget } from "../src/index.js";
import { BACKUP_VOLID, createFakePve, NODE, ordinaryVm } from "./fixtures/fake-pve.js";

drillTargetContract("drill-proxmox", async () => ({
  port: createProxmoxDrillTarget({
    client: createFakePve([ordinaryVm(9901), ordinaryVm(100)]),
    node: NODE,
    storage: "scratch",
    range: { from: 9900, to: 9910 },
    pollMs: 1,
    sleep: async () => {},
  }),
  backup: { kind: "hypervisor-vm", id: BACKUP_VOLID, vmid: 9001, node: NODE, storage: "backups" },
  passingFile: { path: "/etc/app/app.conf" },
  outside: { id: "100", label: "outside" },
  unmarked: { id: "9901", label: "foreign" },
  cleanup: async () => {},
}));
