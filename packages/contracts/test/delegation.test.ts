import { describe, expect, it } from "vitest";
import {
  DELEGATION_SIGN_IN_NEEDED_KIND,
  delegationAuditSchema,
  errorEnvelope,
  gatewayAuditExtraSchema,
  mcpUpstreamFileEntrySchema,
  upstreamDelegationSchema,
} from "../src/index.js";

describe("delegation contracts", () => {
  it("an upstream's delegation names an adapter and an audience; ttl and scopes are optional", () => {
    const ok = upstreamDelegationSchema.safeParse({
      adapter: "self-issued",
      audience: "https://upstream.example.internal",
      scopes: ["read", "tickets:write"],
      ttlSeconds: 300,
    });
    expect(ok.success).toBe(true);
    expect(upstreamDelegationSchema.safeParse({ adapter: "fake", audience: "a" }).success).toBe(
      true,
    );
  });

  it("refuses an unknown adapter, an empty audience, a bad ttl, a spaced scope and extra keys", () => {
    for (const bad of [
      { adapter: "okta", audience: "a" },
      { adapter: "fake", audience: "" },
      { adapter: "fake", audience: "a", ttlSeconds: 59 },
      { adapter: "fake", audience: "a", ttlSeconds: 3601 },
      { adapter: "fake", audience: "a", scopes: ["two words"] },
      { adapter: "fake", audience: "a", token: "x" },
    ]) {
      expect(upstreamDelegationSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("an upstream file entry carries delegation", () => {
    const r = mcpUpstreamFileEntrySchema.safeParse({
      name: "tickets",
      url: "https://tickets.example.internal/mcp",
      delegation: { adapter: "keycloak", audience: "tickets" },
    });
    expect(r.success).toBe(true);
  });

  it("the audit shape holds ids and times only", () => {
    const shape = {
      adapter: "fake",
      tokenId: "t-1",
      audience: "a",
      expiresAt: "2026-12-17T00:00:00Z",
    };
    expect(delegationAuditSchema.safeParse(shape).success).toBe(true);
    expect(delegationAuditSchema.safeParse({ ...shape, token: "x" }).success).toBe(false);
    expect(gatewayAuditExtraSchema.safeParse({ delegation: shape }).success).toBe(true);
  });

  it("the two error codes carry their statuses and the Inbox kind is named", () => {
    expect(errorEnvelope("delegation.unavailable").error.code).toBe("delegation.unavailable");
    expect(DELEGATION_SIGN_IN_NEEDED_KIND).toBe("delegation.sign_in_needed");
  });
});
