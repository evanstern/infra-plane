// The demo runner (`IP_DEPLOY=fake`, spec 058 quickstart): offers a compose diff and a check diff,
// streams a short run a little slowly so the plan page visibly follows it, and can be told to fail.
import { createFakeDeployRunner, type FakeDeployRunner } from "./fake.js";

export interface DemoDeployRunnerOptions {
  readonly id?: string;
  /** Every deploy fails after its first event (quickstart 5). */
  readonly failing?: boolean;
  readonly eventDelayMs?: number;
}

export const createDemoDeployRunner = (opts: DemoDeployRunnerOptions = {}): FakeDeployRunner => {
  const runner = createFakeDeployRunner({
    id: opts.id ?? "demo-runner",
    previews: ["compose-diff", "check-diff"],
    previewText: {
      "check-diff":
        "--- running\n+++ declared\n@@ shop/web @@\n-image: registry.example.internal/shop/web:4.1.0\n+image: registry.example.internal/shop/web:4.2.0\n",
    },
    eventDelayMs: opts.eventDelayMs ?? 400,
  });
  if (opts.failing) runner.failDeploys("the web service did not become healthy");
  return runner;
};
