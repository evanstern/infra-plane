import { drillTargetContract } from "@infra-plane/core/test/contract";
import { createProxmoxDrillTarget } from "../src/index.js";
import { BACKUP_VOLID, createFakePve, NODE, ordinaryVm } from "./fixtures/fake-pve.js";

const pve = createFakePve([ordinaryVm(9901), ordinaryVm(100)]);
pve.restoredPrograms = {
  psql: () => ({ exitcode: 0, out: "1824\n" }),
  systemctl: () => ({ exitcode: 3, out: "inactive\n" }),
  curl: () => ({ exitcode: 0, out: "ok\n200" }),
};

drillTargetContract("drill-proxmox", async () => ({
  port: createProxmoxDrillTarget({
    client: pve,
    node: NODE,
    storage: "scratch",
    range: { from: 9900, to: 9910 },
    pollMs: 1,
    sleep: async () => {},
  }),
  backup: { kind: "hypervisor-vm", id: BACKUP_VOLID, vmid: 9001, node: NODE, storage: "backups" },
  passingFile: { path: "/etc/app/app.conf" },
  passingExec: [
    {
      kind: "database",
      engine: "postgres",
      query: "select count(*) from orders",
      runAs: "postgres",
    },
    { kind: "http", url: "http://localhost:8080/health", bodyMatches: "ok" },
  ],
  failingExec: { kind: "command", argv: ["systemctl", "is-active", "backup-agent"], retrySec: 0 },
  outside: { id: "100", label: "outside" },
  unmarked: { id: "9901", label: "foreign" },
  cleanup: async () => {},
}));
