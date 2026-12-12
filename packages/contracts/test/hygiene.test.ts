import { describe, expect, it } from "vitest";
import { hygieneEntityViewSchema, hygieneReportSchema, hygieneStateSchema } from "../src/index.js";

describe("hygiene views", () => {
  it("know the five states", () => {
    expect(hygieneStateSchema.options).toEqual([
      "security",
      "reboot",
      "updates",
      "current",
      "unknown",
    ]);
  });

  it("accept an empty not-configured report and entity", () => {
    expect(hygieneReportSchema.parse({ configured: false, rows: [], keys: [] }).rows).toEqual([]);
    expect(
      hygieneEntityViewSchema.parse({
        configured: false,
        entity: "vm:9001",
        name: null,
        state: "unknown",
        facts: null,
        lastAttempt: null,
      }).state,
    ).toBe("unknown");
  });

  it("refuse a field that would carry a key body or a hash", () => {
    const bad = {
      configured: true,
      rows: [],
      keys: [
        {
          fingerprint: "SHA256:x",
          type: "ssh-ed25519",
          comment: "",
          hostCount: 1,
          hosts: [],
          body: "AAAA",
        },
      ],
    };
    expect(hygieneReportSchema.safeParse(bad).success).toBe(false);
  });
});
