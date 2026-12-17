import { describe, expect, it } from "vitest";
import { actorKeyOf, canonicalJson, isStoreError } from "../src/index.js";
import { CANONICAL_INPUTS } from "./canonical-fixtures.js";

// Output of the app's `canonicalJson` for CANONICAL_INPUTS, recorded before the move (spec 171 D4).
// The audit hash is a SHA-256 over this form, so it must never change.
const EXPECTED: readonly string[] = [
  "null",
  "true",
  "0",
  "-1.5",
  '"text \\"quoted\\" é"',
  "null",
  "[]",
  "{}",
  '[1,null,"a",null]',
  '{"a":2,"b":1,"c":{"a":null,"z":[3,{"x":2,"y":1}]}}',
  '{"keep":"yes"}',
  '"2026-12-12T12:00:00.000Z"',
  '{"at":"2026-01-01T00:00:00.000Z","nested":["2026-02-02T00:00:00.000Z"]}',
  '{"":3,"key with space":1,"é":2}',
  '{"arguments":{"count":3,"flags":[true,false],"name":"a"}}',
];

describe("canonicalJson copy", () => {
  it("has one pinned output per input", () => {
    expect(EXPECTED).toHaveLength(CANONICAL_INPUTS.length);
  });
  it("is byte-identical to the core's output for the fixed inputs", () => {
    CANONICAL_INPUTS.forEach((input, i) => {
      expect(canonicalJson(input), `input ${i}`).toBe(EXPECTED[i]);
    });
  });
});

describe("actorKeyOf copy", () => {
  it("names each actor kind as the app does", () => {
    expect(actorKeyOf({ kind: "operator", subject: "s", issuer: "https://idp.test" })).toBe(
      "operator:https://idp.test|s",
    );
    expect(actorKeyOf({ kind: "agent", keyId: "k1" })).toBe("agent:k1");
    expect(actorKeyOf({ kind: "system" })).toBe("system");
    expect(actorKeyOf({ kind: "anonymous" })).toBe("anonymous");
  });
});

describe("isStoreError", () => {
  it("reads the store's PortError shape without importing it", () => {
    const err = Object.assign(new Error("exists"), { code: "Exists" });
    err.name = "PortError(Exists)";
    expect(isStoreError(err, "Exists")).toBe(true);
    expect(isStoreError(err, "VersionConflict")).toBe(false);
    expect(isStoreError(new Error("x"), "Exists")).toBe(false);
    expect(isStoreError("Exists", "Exists")).toBe(false);
  });
});
