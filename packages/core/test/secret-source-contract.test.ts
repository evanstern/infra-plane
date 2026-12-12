import { describe, expect, it } from "vitest";
import {
  assertNoValues,
  type SecretListing,
  secretSourceContract,
} from "./contract/secret-source.contract.js";

const good: SecretListing = {
  secrets: [
    {
      sourceId: "s",
      name: "db-password",
      folder: "shop",
      createdAt: null,
      revisedAt: "2026-06-01T00:00:00.000Z",
    },
  ],
  references: [],
  issues: [{ code: "partial", message: "one entry skipped" }],
};

describe("assertNoValues", () => {
  it("passes a listing of names, folders and times", () => {
    expect(() => assertNoValues(good, ["fixture-not-a-secret-1"])).not.toThrow();
  });

  it("refuses an extra key on a secret, a reference or an issue", () => {
    const withKey = (l: SecretListing, path: "secrets" | "references" | "issues") =>
      ({
        ...l,
        [path]: [{ ...(path === "issues" ? good.issues[0] : good.secrets[0]), password: "x" }],
      }) as unknown as SecretListing;
    for (const p of ["secrets", "references", "issues"] as const) {
      expect(() => assertNoValues(withKey(good, p), [])).toThrow();
    }
  });

  it("refuses a listing whose text holds a forbidden string", () => {
    const leaky = {
      ...good,
      issues: [{ code: "partial" as const, message: "fixture-not-a-secret-1" }],
    };
    expect(() => assertNoValues(leaky, ["fixture-not-a-secret-1"])).toThrow();
  });
});

secretSourceContract("in-memory example", async () => ({
  source: {
    describe: () => ({ id: "mem", kind: "memory", roles: ["manager"] }),
    list: async (deadline: Date) => {
      if (deadline.getTime() < Date.now()) {
        const { PortError } = await import("../src/index.js");
        throw new PortError("Unreachable", "past deadline");
      }
      return good;
    },
  },
  fixtures: { secret: { name: "db-password", folder: "shop" } },
  neverContains: ["fixture-not-a-secret-1"],
  async cleanup() {},
}));
