// Spec 057 T009: the pure helpers of the secrets page.
import { describe, expect, it } from "vitest";
import {
  ageText,
  displayName,
  findingSentence,
  hasSecretRows,
  referencedStacks,
  ruleText,
} from "../app/lib/secrets";
import { EMPTY_SECRETS, INLINE, inventory, OVERDUE, row } from "./secrets-fixtures";

describe("secrets lib", () => {
  it("cuts a name at the display cap", () => {
    expect(displayName("db-password")).toBe("db-password");
    expect(displayName("x".repeat(40))).toBe("x".repeat(40));
    expect(displayName("x".repeat(41))).toBe(`${"x".repeat(39)}…`);
  });

  it("words ages, rules and findings", () => {
    expect(ageText(null)).toBe("unknown");
    expect(ageText(1)).toBe("1 day");
    expect(ageText(200)).toBe("200 days");
    expect(ruleText(OVERDUE)).toBe("every 90 days");
    expect(ruleText(INLINE)).toBe("no rule");
    expect(findingSentence("inline-value")).toMatch(/compose file/);
  });

  it("lists each referencing stack once", () => {
    const ref = OVERDUE.refs[0];
    if (!ref) throw new Error("fixture");
    const two = row({ refs: [ref, { ...ref, unit: "web" }, { ...ref, stack: "other" }] });
    expect(referencedStacks(two).map((s) => s.stack)).toEqual(["demo-shop", "other"]);
  });

  it("shows an entity tab only when rows exist", () => {
    expect(hasSecretRows(null)).toBe(false);
    expect(hasSecretRows(EMPTY_SECRETS)).toBe(false);
    expect(hasSecretRows(inventory())).toBe(true);
  });
});
