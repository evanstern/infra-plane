import { describe, expect, it } from "vitest";
import {
  DEPLOY_PREVIEW_KINDS,
  deployRecordSchema,
  deploysQuerySchema,
  ERROR_CODES,
  isStackPlanAction,
  PLAN_ACTIONS,
  planChangeRequestSchema,
  planFingerprintSchema,
  planSchema,
  planTargetSchema,
  runnerEventSchema,
  stackPlanTargetSchema,
} from "../src/index.js";

const event = { seq: 0, at: "2026-12-12T10:00:00.000Z", kind: "line", text: "hello" };
const record = {
  id: "urn:infra-plane:deploy:1",
  host: "docker-example-01",
  stack: "shop",
  revision: "r2",
  previousRevision: "r1",
  runnerId: "fake",
  kind: "deploy",
  outcome: "succeeded",
  planId: "urn:infra-plane:plan:1",
  actor: "operator",
  startedAt: "2026-12-12T10:00:00.000Z",
  finishedAt: "2026-12-12T10:01:00.000Z",
  eventCount: 1,
  lastEvents: [event],
};
const target = {
  kind: "stack",
  host: "docker-example-01",
  stack: "shop",
  revision: "r2",
  previousRevision: "r1",
  vmid: null,
};
const fingerprint = {
  host: "docker-example-01",
  stack: "shop",
  revision: "r1",
  images: ["example.internal/shop/web:1"],
  targetCounter: 0,
};

describe("deploy wire schemas", () => {
  it("add the two stack actions before storage.remount", () => {
    expect(PLAN_ACTIONS.slice(-14, -12)).toEqual(["stack.deploy", "stack.rollback"]);
    expect(isStackPlanAction("stack.deploy")).toBe(true);
    expect(isStackPlanAction("workload.restart")).toBe(false);
    expect(DEPLOY_PREVIEW_KINDS).toEqual([
      "compose-diff",
      "check-diff",
      "dry-run",
      "route-diff",
      "record-table",
      "iac-plan",
      "ext-call",
      "host-command",
      "cert-renewal",
      "network-scan",
      "sandbox-check",
    ]);
  });

  it("accept a deploy record and refuse an unknown outcome or more than 20 events", () => {
    expect(deployRecordSchema.safeParse(record).success).toBe(true);
    expect(deployRecordSchema.safeParse({ ...record, outcome: "weird" }).success).toBe(false);
    expect(
      deployRecordSchema.safeParse({
        ...record,
        lastEvents: Array.from({ length: 21 }, (_, i) => ({ ...event, seq: i })),
      }).success,
    ).toBe(false);
    expect(runnerEventSchema.safeParse({ ...event, kind: "other" }).success).toBe(false);
  });

  it("requires a stack key on the deploys query", () => {
    expect(deploysQuerySchema.safeParse({ stack: "docker-example-01/shop" }).success).toBe(true);
    expect(deploysQuerySchema.safeParse({}).success).toBe(false);
  });

  it("reads a stack target and fingerprint through the plan unions", () => {
    expect(stackPlanTargetSchema.parse(target).kind).toBe("stack");
    expect(planTargetSchema.parse(target)).toEqual(target);
    expect(planFingerprintSchema.parse(fingerprint)).toEqual(fingerprint);
  });

  it("carries previews on a plan", () => {
    const plan = {
      id: "p",
      version: 1,
      createdAt: "2026-12-12T10:00:00.000Z",
      action: "stack.deploy",
      target,
      vmid: null,
      params: {},
      requestedBy: { kind: "operator", subject: "s", issuer: "i" },
      fingerprint,
      steps: [],
      destructive: false,
      expectedResult: "x",
      status: "pending",
      expiresAt: "2026-12-12T10:15:00.000Z",
      updatedAt: "2026-12-12T10:00:00.000Z",
      approvalId: null,
      outcome: null,
      outcomeMessage: null,
      previews: [{ kind: "check-diff", ok: false, text: "", error: "boom", truncated: false }],
    };
    const parsed = planSchema.safeParse(plan);
    expect(parsed.success).toBe(true);
    expect(planSchema.safeParse({ ...plan, previews: [{ kind: "nope" }] }).success).toBe(false);
  });
});

describe("plan requests for stacks", () => {
  const ok = (v: unknown) => planChangeRequestSchema.safeParse(v).success;

  it("take a host and a stack, with an optional revision for a deploy", () => {
    expect(ok({ action: "stack.deploy", host: "docker-example-01", stack: "shop" })).toBe(true);
    expect(
      ok({
        action: "stack.deploy",
        host: "docker-example-01",
        stack: "shop",
        params: { revision: "r1" },
      }),
    ).toBe(true);
  });

  it("require the revision of a rollback", () => {
    const base = { action: "stack.rollback", host: "docker-example-01", stack: "shop" };
    expect(ok(base)).toBe(false);
    expect(ok({ ...base, params: { revision: "r1" } })).toBe(true);
    expect(ok({ ...base, params: { revision: "" } })).toBe(false);
  });

  it("refuse a missing host or stack, a vmid, and a stack on another action", () => {
    expect(ok({ action: "stack.deploy", stack: "shop" })).toBe(false);
    expect(ok({ action: "stack.deploy", host: "docker-example-01" })).toBe(false);
    expect(ok({ action: "stack.deploy", host: "h", stack: "s", vmid: 1 })).toBe(false);
    expect(ok({ action: "workload.restart", host: "h", workloadId: "w", stack: "s" })).toBe(false);
    expect(ok({ action: "vm.start", vmid: 1, stack: "s" })).toBe(false);
  });
});

describe("deploy error codes", () => {
  it("are appended last as 409 and 400", () => {
    const keys = Object.keys(ERROR_CODES);
    const first = keys.indexOf("deploy.no_runner");
    expect(keys.slice(first, first + 3)).toEqual([
      "deploy.no_runner",
      "deploy.up_to_date",
      "deploy.bad_entity",
    ]);
    expect(ERROR_CODES["deploy.no_runner"].status).toBe(409);
    expect(ERROR_CODES["deploy.up_to_date"].status).toBe(409);
    expect(ERROR_CODES["deploy.bad_entity"].status).toBe(400);
  });
});
