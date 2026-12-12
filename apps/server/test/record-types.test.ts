import { checkRecordOwnership, type RecordRouting } from "@infra-plane/core";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { RECORD_TYPES } from "../src/record-types.js";

describe("server record routing", () => {
  it("routes every record type, so start-up ownership checks pass", () => {
    const store = createMemoryStore();
    const routing = Object.fromEntries(
      RECORD_TYPES.map((t) => [t, { ownerId: "builtin-memory", store }]),
    ) as RecordRouting;
    expect(RECORD_TYPES).toContain("task-log");
    expect(RECORD_TYPES).toContain("conversation");
    expect(RECORD_TYPES).toContain("answer");
    expect(RECORD_TYPES).toContain("host-facts");
    expect(RECORD_TYPES).toContain("network-sync");
    expect(RECORD_TYPES).toContain("dns-managed");
    expect(RECORD_TYPES).toContain("vm-proposal");
    expect(RECORD_TYPES).toContain("iac-apply");
    expect(RECORD_TYPES).toContain("image-update-check");
    expect(RECORD_TYPES).toContain("image-update");
    expect(() => checkRecordOwnership(routing)).not.toThrow();
  });
});
