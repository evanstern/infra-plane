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
  ] as const)("refuses %s without required capability", (type, caps, re) => {
    const bad = { ownerId: "builtin", store: storeWith(caps) };
    const table = routing({ [type]: bad });
    expect(() => checkRecordOwnership(table)).toThrow(re);
  });
});
