// Shared fixtures for the deploy screens (spec 058): deploy records and the stack read around them.
import type { DeployRecordView, DeploysResponse } from "@infra-plane/contracts";

export const KEY = "docker-example-01/demo-shop";

export const record = (over: Partial<DeployRecordView> = {}): DeployRecordView => ({
  id: "dep-1",
  host: "docker-example-01",
  stack: "demo-shop",
  revision: "3c7d09e8f1a24b56",
  previousRevision: "9f2c41ab77d0e1c3",
  runnerId: "demo-runner",
  kind: "deploy",
  outcome: "succeeded",
  planId: "plan-1",
  actor: "Ada Operator",
  startedAt: "2026-12-11T10:00:00Z",
  finishedAt: "2026-12-11T10:00:30Z",
  eventCount: 5,
  lastEvents: [
    { seq: 0, at: "2026-12-11T10:00:01Z", kind: "task-start", text: "TASK [pull images]" },
    { seq: 1, at: "2026-12-11T10:00:02Z", kind: "ok", text: "web is up" },
  ],
  ...over,
});

export const RUNNER = {
  id: "demo-runner",
  kind: "fake",
  previews: ["compose-diff", "check-diff"] as ("compose-diff" | "check-diff")[],
};

/** Two successful deploys: rev-2 is current, rev-1 is earlier. */
export const TWO_DEPLOYS: DeploysResponse = {
  deploys: [
    record(),
    record({
      id: "dep-0",
      revision: "9f2c41ab77d0e1c3",
      previousRevision: null,
      planId: "plan-0",
      startedAt: "2026-12-09T10:00:00Z",
    }),
  ],
  runner: RUNNER,
  declaredRevision: "3c7d09e8f1a24b56",
  history: true,
};

export const NO_RUNNER: DeploysResponse = {
  deploys: [],
  runner: null,
  declaredRevision: null,
  history: null,
};

export const PLAN_JSON = {
  id: "plan-9",
  version: 1,
  createdAt: "2026-12-11T10:00:00Z",
  action: "stack.rollback",
  target: {
    kind: "stack",
    host: "docker-example-01",
    stack: "demo-shop",
    revision: "9f2c41ab77d0e1c3",
    previousRevision: "3c7d09e8f1a24b56",
    vmid: null,
  },
  vmid: null,
  params: { revision: "9f2c41ab77d0e1c3" },
  requestedBy: { kind: "operator", subject: "op", issuer: "https://idp.example.internal" },
  fingerprint: {
    host: "docker-example-01",
    stack: "demo-shop",
    revision: "3c7d09e8f1a24b56",
    images: [],
    targetCounter: 0,
  },
  steps: [],
  destructive: false,
  expectedResult: "rolled back",
  status: "pending",
  expiresAt: "2026-12-12T10:00:00Z",
  updatedAt: "2026-12-11T10:00:00Z",
  approvalId: null,
  outcome: null,
  outcomeMessage: null,
};
