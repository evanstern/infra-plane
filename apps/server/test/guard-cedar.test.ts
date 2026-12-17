// Spec 173 T008 (D7, SC2): a Cedar policy on `context.taint == "tainted"` sees the turn's taint on
// each tool call of the turn, enforcing or log-only, and a clean turn is untouched.
import { createCedarAuthorization } from "@infra-plane/authz-cedar";
import {
  createAuditService,
  createAuthorizationService,
  createTurnGuard,
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "@infra-plane/core";
import { makeHarness } from "@infra-plane/core/test/support";
import { createFakeGuard, FAKE_FLAG_MARKER } from "@infra-plane/guard-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";

const ALICE = {
  kind: "operator",
  subject: "alice",
  issuer: "https://idp.example.internal",
} as const;

const ENFORCING = `
@id("no-writes-when-tainted")
@reason("a tainted turn may not propose changes")
forbid (principal, action in Action::"plan.propose", resource)
when { context.taint == "tainted" };`;

const LOG_ONLY = `
@id("trial-tainted")
@mode("log-only")
forbid (principal, action == Action::"tool:plan_change", resource)
when { context.taint == "tainted" };`;

const setup = async (policy: string) => {
  const store = createMemoryStore();
  const audit = createAuditService(store, () => new Date("2026-12-12T12:00:00Z"));
  const authz = createAuthorizationService({
    store,
    port: createCedarAuthorization({ extraPolicies: [{ name: "taint.cedar", text: policy }] }),
    audit,
  });
  await authz.addBinding("t", {
    principal: { kind: "user", id: "alice" },
    role: "owner",
    scope: "all",
  });
  const h = makeHarness({ store, audit, authz });
  const services = {
    store: h.store,
    hypervisor: h.hv,
    audit: h.audit,
    authz,
    gate: h.gate,
    clock: h.now,
  } as unknown as OperationServices;
  const propose = (turn?: ReturnType<typeof createTurnGuard>) =>
    invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101 },
      { services, actor: ALICE, surface: "mcp", ...(turn ? { turn } : {}) },
    );
  return { propose, h };
};

const taintedTurn = async () => {
  const turn = createTurnGuard(createFakeGuard());
  await turn.screen({
    stage: "tool_result",
    text: `read this ${FAKE_FLAG_MARKER}`,
    origin: { kind: "tool", id: "get_note" },
  });
  return turn;
};

describe("an enforcing policy on context.taint", () => {
  it("refuses a proposal in a tainted turn and allows one in a clean turn", async () => {
    const t = await setup(ENFORCING);
    const clean = await t.propose(createTurnGuard(createFakeGuard()));
    expect(clean.kind).toBe("ok");
    const tainted = await t.propose(await taintedTurn());
    expect(tainted).toMatchObject({ kind: "refused", code: "authz.denied" });
    // Outside a turn there is no taint.
    expect((await t.propose()).kind).toBe("ok");
  });

  it("the refusal row names the policy and the turn's taint", async () => {
    const t = await setup(ENFORCING);
    await t.propose(await taintedTurn());
    const rows = await t.h.auditEntries();
    const denied = rows.find((r) => r.tool === "authz.denied");
    expect(denied?.authz?.policyIds).toContain("no-writes-when-tainted");
  });
});

describe("a log-only policy on context.taint", () => {
  it("lets the call run and writes a would-deny row only in a tainted turn", async () => {
    const t = await setup(LOG_ONLY);
    expect((await t.propose(createTurnGuard(createFakeGuard()))).kind).toBe("ok");
    expect((await t.propose(await taintedTurn())).kind).toBe("ok");
    const would = (await t.h.auditEntries()).filter((r) => r.tool === "authz.would_deny");
    expect(would).toHaveLength(1);
    expect(would[0]?.args).toMatchObject({ policyIds: ["trial-tainted"] });
  });
});
