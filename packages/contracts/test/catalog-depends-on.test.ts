import { describe, expect, it } from "vitest";
import { catalogFieldsSchema, planSchema } from "../src/index.js";

describe("catalog dependsOn", () => {
  const fields = {
    displayName: null,
    purpose: "",
    placement: null,
    docs: [],
    backup: null,
    notes: "",
  };

  it("defaults to empty for older entries", () => {
    expect(catalogFieldsSchema.parse(fields).dependsOn).toEqual([]);
  });

  it("accepts rows and refuses a long label, an empty label and more than 20 rows", () => {
    const row = { service: "blog", label: "reads" };
    expect(catalogFieldsSchema.safeParse({ ...fields, dependsOn: [row] }).success).toBe(true);
    for (const bad of [
      [{ ...row, label: "" }],
      [{ ...row, label: "x".repeat(41) }],
      [{ ...row, service: "Not A Name" }],
      Array.from({ length: 21 }, () => row),
    ]) {
      expect(catalogFieldsSchema.safeParse({ ...fields, dependsOn: bad }).success).toBe(false);
    }
  });
});

describe("plan blastRadius", () => {
  it("is optional on the plan schema", () => {
    expect(planSchema.shape.blastRadius.safeParse(undefined).success).toBe(true);
    expect(planSchema.shape.blastRadius.safeParse({ target: "nope" }).success).toBe(false);
  });
});
