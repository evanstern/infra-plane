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
    ],
  });

iacRunnerContract("iac-fake", async () => ({
  runner: build(),
  expected: { id: "iac-example", kind: "fake", workspaces: ["network", "compute", "broken"] },
  inSync: "network",
  drifted: { workspace: "compute", addrs: ["example_vm.web", "example_vm.db"] },
  failing() {
    return { runner: build(), workspace: "broken", errorWord: "exit-error" as const };
  },
  async cleanup() {},
}));
