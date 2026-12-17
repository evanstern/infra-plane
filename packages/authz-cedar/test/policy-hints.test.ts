// Spec 184 T003: a policy-hint snippet is checked against the generated schema before it is
// filed. The miner here runs over a hand-built window with the real validator. Placeholders only.
import {
  type AuditEntry,
  type AuditWindow,
  type MinerContext,
  permitSnippet,
  policyHintsMiner,
} from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createCedarAuthorization, validatePolicySnippet } from "../src/index.js";

const row = (seq: number, day: number, resource = "vm:900", action = "tool:plan_change") =>
  ({
    id: `a${seq}`,
    version: 1,
    createdAt: new Date(),
    seq,
    at: new Date(Date.UTC(2026, 11, 14 + day, 8, seq)),
    actor: { kind: "agent", keyId: "demo-agent" },
    surface: "mcp",
    tool: "authz.denied",
    target: { action, resource, via: "plan_change" },
    args: { action, resource, policyIds: [] },
    planId: null,
    outcome: "refused",
    reason: "denied",
    prevHash: "0",
    hash: `h${seq}`,
    authz: { decision: "deny", policyIds: [] },
  }) as unknown as AuditEntry;

const windowOf = (rows: AuditEntry[]): AuditWindow => ({
  rows,
  fromSeq: 1,
  toSeq: rows.length,
  from: new Date(Date.UTC(2026, 11, 13)),
  to: new Date(Date.UTC(2026, 11, 20)),
});

const ctx: MinerContext = {
  now: new Date(Date.UTC(2026, 11, 20)),
  records: { get: async () => null },
  gapMinQuestions: 3,
  validatePolicy: (t) => validatePolicySnippet(t),
};

describe("validatePolicySnippet", () => {
  it("accepts a generated permit and refuses text the schema rejects", () => {
    const ok = permitSnippet({
      principalType: "AgentKey",
      principalId: "demo-agent",
      action: "tool:plan_change",
      resource: "vm:900",
    });
    expect(validatePolicySnippet(ok)).toBe(true);
    expect(
      validatePolicySnippet('permit (principal, action == Action::"tool:nope", resource);'),
    ).toBe(false);
    expect(validatePolicySnippet("permit (principal, action,")).toBe(false);
    expect(validatePolicySnippet("// only a comment")).toBe(true);
  });

  it("a coarse action and a host group are valid too", () => {
    const s = permitSnippet({
      principalType: "User",
      principalId: "op-1",
      action: "read",
      resource: "host:demo-web",
    });
    expect(s).toContain('action in Action::"read"');
    expect(s).toContain('resource in Resource::"host:demo-web"');
    expect(validatePolicySnippet(s)).toBe(true);
  });
});

describe("policy-hints over a seeded window with the real schema", () => {
  const five = [1, 2, 3, 4, 5].map((n) => row(n, n % 2));

  it("5 denials across 2 days give one hint with a schema-valid snippet", async () => {
    const out = await policyHintsMiner.mine(windowOf(five), ctx);
    expect(out).toHaveLength(1);
    const a = out[0]?.proposal.action;
    if (a?.kind !== "policy-hint") throw new Error("kind");
    expect(a.cedar).toContain("permit (");
    expect(validatePolicySnippet(a.cedar)).toBe(true);
    // The snippet loads as a policy beside the base set.
    const port = createCedarAuthorization({
      extraPolicies: [{ name: "hint.cedar", text: a.cedar }],
    });
    expect(port.validate().ok).toBe(true);
  });

  it("a snippet that fails validation is dropped and the finding is kept as text", async () => {
    const rows = [1, 2, 3, 4, 5].map((n) => row(n, n % 2, "vm:900", "tool:does_not_exist"));
    const out = await policyHintsMiner.mine(windowOf(rows), ctx);
    expect(out).toHaveLength(1);
    const a = out[0]?.proposal.action;
    if (a?.kind !== "policy-hint") throw new Error("kind");
    expect(a.cedar).toBe("");
    expect(a.explanation).toContain("denied tool:does_not_exist");
  });

  it("without a validator no snippet is filed", async () => {
    const { validatePolicy: _v, ...bare } = ctx;
    const out = await policyHintsMiner.mine(windowOf(five), bare);
    const a = out[0]?.proposal.action;
    if (a?.kind !== "policy-hint") throw new Error("kind");
    expect(a.cedar).toBe("");
  });
});
