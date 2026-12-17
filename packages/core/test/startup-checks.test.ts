import { describe, expect, it } from "vitest";
import { checkRecordOwnership } from "../src/app/startup-checks.js";
import type { RecordStorePort, StoreCapabilities } from "../src/ports/record-store.js";

const full: StoreCapabilities = {
  appendOnly: true,
  transactions: true,
  conditionalWrite: true,
  retention: true,
};
const storeWith = (caps: Partial<StoreCapabilities>): RecordStorePort =>
  ({ capabilities: () => ({ ...full, ...caps }) }) as unknown as RecordStorePort;

const routing = (over: Record<string, { ownerId: string; store: RecordStorePort }> = {}) => {
  const s = { ownerId: "builtin", store: storeWith({}) };
  return {
    plan: s,
    approval: s,
    "target-counter": s,
    audit: s,
    session: s,
    "agent-key": s,
    "task-log": s,
    conversation: s,
    answer: s,
    "restore-proof": s,
    "inbox-disposition": s,
    alert: s,
    "alert-group": s,
    heartbeat: s,
    notification: s,
    schedule: s,
    "schedule-run": s,
    "host-facts": s,
    "host-access": s,
    "backup-skip": s,
    "mcp-upstream": s,
    "mcp-bundle": s,
    sandbox: s,
    "gateway-task": s,
    "delegation-signin": s,
    "agent-runtime": s,
    "agent-run": s,
    "capacity-sample": s,
    "agent-report": s,
    deploy: s,
    "network-sync": s,
    "vm-proposal": s,
    "iac-apply": s,
    "dns-managed": s,
    "image-update-check": s,
    "image-update": s,
    "eval-run": s,
    "eval-transcript": s,
    "eval-case-draft": s,
    "eval-matrix": s,
    "guard-eval": s,
    "research-item": s,
    "retro-run": s,
    "drift-check": s,
    incident: s,
    postmortem: s,
    "reconcile-setting": s,
    "expiry-reading": s,
    "expiry-windows": s,
    "storage-share": s,
    "engine-call": s,
    "runbook-run": s,
    "host-command-run": s,
    credential: s,
    "authz-binding": s,
    "authz-person": s,
    "model-config": s,
    "status-note": s,
    wiki: s,
    "audit-export": s,
    "audit-export-state": s,
    "discovered-device": s,
    "network-scan": s,
    "history-point": s,
    ...over,
  } as Parameters<typeof checkRecordOwnership>[0];
};

describe("checkRecordOwnership", () => {
  it("accepts a coherent table", () => {
    expect(() => checkRecordOwnership(routing())).not.toThrow();
  });

  it("allows audit to live in a different store", () => {
    expect(() =>
      checkRecordOwnership(routing({ audit: { ownerId: "ext", store: storeWith({}) } })),
    ).not.toThrow();
  });

  it("refuses a split of plan, approval and target-counter", () => {
    const other = { ownerId: "other", store: storeWith({}) };
    expect(() => checkRecordOwnership(routing({ approval: other }))).toThrow(
      /plan, approval and target-counter/,
    );
    expect(() => checkRecordOwnership(routing({ "target-counter": other }))).toThrow(
      /share one owning store/,
    );
  });

  it.each([
    ["plan", { transactions: false }, /plan.*transactions/],
    ["approval", { conditionalWrite: false }, /approval.*conditionalWrite/],
    ["target-counter", { transactions: false }, /target-counter.*transactions/],
    ["audit", { appendOnly: false }, /audit.*appendOnly/],
    ["session", { conditionalWrite: false }, /session.*conditionalWrite/],
    ["agent-key", { conditionalWrite: false }, /agent-key.*conditionalWrite/],
    ["conversation", { transactions: false }, /conversation.*transactions/],
    ["conversation", { conditionalWrite: false }, /conversation.*conditionalWrite/],
    ["answer", { transactions: false }, /answer.*transactions/],
    ["answer", { conditionalWrite: false }, /answer.*conditionalWrite/],
  ] as const)("refuses %s without required capability", (type, caps, re) => {
    const bad = { ownerId: "builtin", store: storeWith(caps) };
    const table = routing({ [type]: bad });
    expect(() => checkRecordOwnership(table)).toThrow(re);
  });

  it("refuses a split of conversation and answer", () => {
    const other = { ownerId: "other", store: storeWith({}) };
    expect(() => checkRecordOwnership(routing({ answer: other }))).toThrow(
      /conversation and answer.*share one owning store/,
    );
  });

  it("allows conversation and answer in a different store from plan", () => {
    const other = { ownerId: "other", store: storeWith({}) };
    expect(() =>
      checkRecordOwnership(routing({ conversation: other, answer: other })),
    ).not.toThrow();
  });

  it("requires conditional writes for schedule and schedule-run", () => {
    const weak = { ownerId: "weak", store: storeWith({ conditionalWrite: false }) };
    expect(() => checkRecordOwnership(routing({ schedule: weak }))).toThrow(
      /schedule lacks required capabilities: conditionalWrite/,
    );
    expect(() => checkRecordOwnership(routing({ "schedule-run": weak }))).toThrow(
      /schedule-run lacks required capabilities: conditionalWrite/,
    );
  });

  it("requires conditional writes for capacity-sample", () => {
    const weak = { ownerId: "weak", store: storeWith({ conditionalWrite: false }) };
    expect(() => checkRecordOwnership(routing({ "capacity-sample": weak }))).toThrow(
      /capacity-sample lacks required capabilities: conditionalWrite/,
    );
  });
  it("requires conditional writes for host-facts (spec 048)", () => {
    const weak = { ownerId: "weak", store: storeWith({ conditionalWrite: false }) };
    expect(() => checkRecordOwnership(routing({ "host-facts": weak }))).toThrow(
      /host-facts lacks required capabilities: conditionalWrite/,
    );
  });
});

describe("checkRecordOwnership for the alert record types", () => {
  it.each(["alert", "alert-group", "heartbeat", "notification"] as const)(
    "needs conditional writes for %s",
    (type) => {
      expect(() =>
        checkRecordOwnership(
          routing({ [type]: { ownerId: "weak", store: storeWith({ conditionalWrite: false }) } }),
        ),
      ).toThrow(/conditionalWrite/);
    },
  );
});
