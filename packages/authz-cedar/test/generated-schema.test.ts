import { readFileSync } from "node:fs";
import { operationRegistry, toolActionSpecs } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createCedarAuthorization, generatedSchemaText } from "../src/index.js";

describe("generated Cedar schema", () => {
  it("has one action per registry operation, inside its coarse group", () => {
    const specs = toolActionSpecs(operationRegistry.list);
    expect(specs.length).toBe(operationRegistry.list.length);
    const text = generatedSchemaText(specs);
    expect(text).toContain('action "tool:plan_change" in ["plan.propose"]');
    expect(text).toContain('action "tool:get_vm" in ["read"]');
    expect(text).toContain('action "ext.read" in ["read"]');
    expect(text).toContain('action "ext.change" in ["change"]');
  });

  it("matches the committed policies/generated.cedarschema (run `pnpm --filter @infra-plane/authz-cedar run generate`)", () => {
    const committed = readFileSync(
      new URL("../policies/generated.cedarschema", import.meta.url),
      "utf8",
    );
    expect(committed).toBe(generatedSchemaText(toolActionSpecs(operationRegistry.list)));
  });

  it("validates the shipped policies against the generated schema", () => {
    expect(createCedarAuthorization().validate()).toEqual({ ok: true, errors: [] });
  });
});
