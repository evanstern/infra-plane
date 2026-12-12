import { deployRunnerContract } from "@infra-plane/core/test/contract";
import { createFakeDeployRunner } from "../src/index.js";

const SECRET = "fixture-not-a-secret-1";

const request = {
  host: "docker-example-01",
  stack: "shop",
  revision: "r2",
  previousRevision: "r1",
  kind: "deploy",
} as const;

const build = () =>
  createFakeDeployRunner({
    id: "runner-example",
    previews: ["compose-diff", "check-diff", "dry-run"],
    script: [
      { kind: "task-start", text: "TASK [start]" },
      { kind: "ok", text: `token is ${SECRET}` },
    ],
    previewText: { "check-diff": `diff with ${SECRET}`, "dry-run": "nothing to do" },
    secrets: [SECRET],
  });

deployRunnerContract("deploy-fake", async () => ({
  runner: build(),
  expected: {
    id: "runner-example",
    kind: "fake",
    previews: ["compose-diff", "check-diff", "dry-run"],
  },
  request,
  failing() {
    const r = build();
    r.failDeploys(`it broke with ${SECRET}`);
    return { runner: r, request };
  },
  failingPreview() {
    const r = build();
    r.failPreview("check-diff", "check mode failed");
    return { runner: r, request, kind: "check-diff" as const };
  },
  neverContains: [SECRET],
  async cleanup() {},
}));
