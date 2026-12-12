import { iacRunnerContract } from "@infra-plane/core/test/contract";
import { createFakeIacRunner } from "../src/index.js";

const build = () =>
  createFakeIacRunner({
    id: "iac-example",
    workspaces: [
      { id: "network" },
      {
        id: "compute",
        drift: [
          { addr: "example_vm.web", action: "update", attributes: ["memory"], sensitive: false },
          { addr: "example_vm.db", action: "delete", attributes: [], sensitive: false },
        ],
      },
      { id: "broken", fail: "exit-error" },
      { id: "provision" },
    ],
  });

iacRunnerContract("iac-fake", async () => {
  const runner = build();
  let n = 0;
  return {
    runner,
    expected: {
      id: "iac-example",
      kind: "fake",
      workspaces: ["network", "compute", "broken", "provision"],
    },
    inSync: "network",
    drifted: { workspace: "compute", addrs: ["example_vm.web", "example_vm.db"] },
    failing() {
      return { runner: build(), workspace: "broken", errorWord: "exit-error" as const };
    },
    write: {
      async arm() {
        n += 1;
        runner.commit("provision", `rev-${n}`, [
          { path: "vms/web-a.tf", content: "resource placeholder" },
        ]);
      },
      workspace: "provision",
      pendingAddrs: ["fake_vm.web-a"],
      overlay: [{ path: "vms/db-b.tf", content: "resource placeholder" }],
      overlayAddrs: ["fake_vm.db-b"],
      failingOverlay: {
        overlay: [{ path: "vms/bad.tf", content: "fake-error: locked\n" }],
        errorWord: "locked",
      },
    },
    async cleanup() {},
  };
});

// A runner with no capabilities keeps the read-only contract: no plan, apply or revision method.
iacRunnerContract("iac-fake (read only)", async () => ({
  runner: createFakeIacRunner({
    id: "iac-ro",
    capabilities: { plan: false, apply: false, revision: false },
    workspaces: [
      { id: "network" },
      {
        id: "compute",
        drift: [{ addr: "example_vm.web", action: "update", attributes: [], sensitive: false }],
      },
    ],
  }),
  expected: { id: "iac-ro", kind: "fake", workspaces: ["network", "compute"] },
  inSync: "network",
  drifted: { workspace: "compute", addrs: ["example_vm.web"] },
  async cleanup() {},
}));
