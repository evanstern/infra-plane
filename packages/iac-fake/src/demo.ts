// The demo runner (`IP_IAC=fake`, spec 073 quickstart): one workspace in sync and one drifted, with
// placeholder resource names only.
import { createFakeIacRunner, type FakeIacRunner } from "./fake.js";

export interface DemoIacRunnerOptions {
  readonly id?: string;
}

export const createDemoIacRunner = (opts: DemoIacRunnerOptions = {}): FakeIacRunner =>
  createFakeIacRunner({
    id: opts.id ?? "demo-iac",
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
