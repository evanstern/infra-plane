// The demo runner (`IP_IAC=fake`, spec 073 quickstart): one workspace in sync and one drifted, with
// placeholder resource names only.
import { createFakeIacRunner, type FakeApplyEvent, type FakeIacRunner } from "./fake.js";

export interface DemoIacRunnerOptions {
  readonly id?: string;
  /** Spec 076: runs when a saved plan is applied; phase 4 wires it to the shared fake hypervisor. */
  readonly onApply?: (event: FakeApplyEvent) => void | Promise<void>;
}

export const createDemoIacRunner = (opts: DemoIacRunnerOptions = {}): FakeIacRunner =>
  createFakeIacRunner({
    id: opts.id ?? "demo-iac",
    ...(opts.onApply ? { onApply: opts.onApply } : {}),
    workspaces: [
      { id: "network" },
      {
        id: "compute",
        drift: [
          {
            addr: "example_vm.web",
            action: "update",
            attributes: ["memory", "tags"],
            sensitive: false,
          },
        ],
      },
    ],
  });
