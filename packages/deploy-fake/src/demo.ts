// The demo runner (`IP_DEPLOY=fake`, spec 058 quickstart): offers a compose diff and a check diff,
// streams a short run a little slowly so the plan page visibly follows it, and can be told to fail.
import { createFakeDeployRunner, type FakeDeployRunner } from "./fake.js";

/**
 * The declared revision a demo stack ends at. A scheduled check (spec 073) asks the runner for the
 * check-mode diff of the revision the stack last deployed (`revision` equal to `previousRevision`);
 * once that is the last demo revision the runner reports no difference. A plan's own preview (a
 * different pair) keeps the scripted diff, as before.
 */
const DEMO_FINAL_REVISIONS: readonly string[] = ["shop-rev-2", "proxy-rev-2"];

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
      "check-diff": (req) =>
        req.revision === req.previousRevision && DEMO_FINAL_REVISIONS.includes(req.revision)
          ? ""
          : "--- running\n+++ declared\n@@ shop/web @@\n-image: registry.example.internal/shop/web:4.1.0\n+image: registry.example.internal/shop/web:4.2.0\n",
    },
    eventDelayMs: opts.eventDelayMs ?? 400,
  });
  if (opts.failing) runner.failDeploys("the web service did not become healthy");
  return runner;
};
