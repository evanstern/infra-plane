// Spec 171 D4: the gateway's copy of `canonicalJson` and `actorKeyOf` gives byte-identical output
// to the core's for a fixed set of inputs, so the audit hash does not change.

import { actorKeyOf, canonicalJson } from "@infra-plane/core";
import {
  actorKeyOf as gatewayActorKeyOf,
  canonicalJson as gatewayCanonicalJson,
} from "@infra-plane/gateway";
import { describe, expect, it } from "vitest";
import { CANONICAL_INPUTS } from "../../../packages/gateway/test/canonical-fixtures.js";

describe("gateway util parity with the core", () => {
  it("canonicalJson is byte-identical for the fixed inputs", () => {
    CANONICAL_INPUTS.forEach((input, i) => {
      expect(gatewayCanonicalJson(input), `input ${i}`).toBe(canonicalJson(input));
    });
  });
  it("actorKeyOf is identical for every actor kind", () => {
    for (const actor of [
      { kind: "operator", subject: "s", issuer: "https://idp.test" },
      { kind: "agent", keyId: "k1" },
      { kind: "system" },
      { kind: "anonymous" },
    ] as const) {
      expect(gatewayActorKeyOf(actor)).toBe(actorKeyOf(actor));
    }
  });
});
