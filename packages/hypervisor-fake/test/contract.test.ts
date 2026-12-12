import { hypervisorContract } from "@infra-plane/core/test/contract";
import { createFakeHypervisor, type FakeSeed } from "../src/index.js";

const vm = (vmid: number, name: string, extra: object = {}) => ({
  vmid,
  name,
  node: "node-a",
  status: "running" as const,
  ...extra,
});

const seed = (): FakeSeed => ({
  nodes: [{ name: "node-a" }],
  vms: [
    vm(1, "running"),
    vm(2, "stopped", { status: "stopped" }),
    vm(3, "ignores-shutdown", { ignoresShutdown: true }),
    vm(4, "no-snapshot-storage", { snapshotStorage: false }),
    vm(5, "memory-blocked", { memoryBlocked: true }),
    vm(6, "locked", { lock: "backup" }),
    vm(7, "template", { template: true, status: "stopped" }),
    vm(8, "container", { kind: "lxc" }),
  ],
});

hypervisorContract("fake", async () => {
  const hv = createFakeHypervisor({ seed: seed(), taskDelayMs: 5 });
  const ref = (vmid: number) => ({ node: "node-a", vmid });
  return {
    hv,
    fixtures: {
      running: ref(1),
      stopped: ref(2),
      ignoresShutdown: ref(3),
      noSnapshotStorage: ref(4),
      memoryBlocked: ref(5),
      locked: ref(6),
      missing: ref(999),
      template: ref(7),
    },
    async waitForTask(task) {
      for (let i = 0; i < 1000; i++) {
        const state = await hv.taskStatus(task);
        if (state.status !== "running") return state;
        await new Promise((r) => setTimeout(r, 2));
      }
      throw new Error("task did not finish");
    },
    async cleanup() {},
  };
});
