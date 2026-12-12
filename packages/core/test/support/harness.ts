// Shared gate test harness: stub hypervisor, mini store, controllable clock, instant-ish sleep.
import { type AuditService, createAuditService } from "../../src/app/audit-service.js";
import { createGate, type Gate, type GateCaller, type GateOptions } from "../../src/app/gate.js";
import type { Actor, AuditEntry } from "../../src/domain/audit.js";
import { createMiniStore, type MiniStore } from "./mini-store.js";
import { createStubHypervisor, type StubHypervisor } from "./stub-hypervisor.js";

export const operator: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };
export const agent: Actor = { kind: "agent", keyId: "key-1" };
export const opCaller: GateCaller = { actor: operator, surface: "ui" };
export const agentCaller: GateCaller = { actor: agent, surface: "mcp" };

export interface Harness {
  gate: Gate;
  hv: StubHypervisor;
  store: MiniStore;
  audit: AuditService;
  now: () => Date;
  advance(ms: number): void;
  auditEntries(): Promise<AuditEntry[]>;
}

export const makeHarness = (over: Partial<GateOptions> = {}): Harness => {
  let t = Date.parse("2026-01-01T00:00:00.000Z");
  const clock = () => new Date(t);
  const store = (over.store as MiniStore | undefined) ?? createMiniStore();
  const hv = createStubHypervisor();
  const audit = over.audit ?? createAuditService(store, clock);
  // The sleep advances the injected clock and yields a macrotask so timers can fire.
  const sleep = async (ms: number) => {
    t += ms;
    await new Promise<void>((r) => setTimeout(r, 0));
  };
  const gate = createGate({
    store,
    hypervisor: hv,
    audit,
    clock,
    adapter: "stub",
    pollMs: 1,
    sleep,
    ...over,
  });
  return {
    gate,
    hv,
    store,
    audit,
    now: clock,
    advance: (ms) => {
      t += ms;
    },
    auditEntries: async () =>
      (await store.query<AuditEntry>("audit", {}, { limit: 1000 })).items.sort(
        (a, b) => a.seq - b.seq,
      ),
  };
};

/** plan → approve; returns the approved plan. */
export const planApproved = async (
  h: Harness,
  action: string,
  vmid: number,
  params?: Record<string, unknown>,
) => {
  const p = await h.gate.planChange(opCaller, { action, vmid, ...(params ? { params } : {}) });
  return h.gate.approve(operator, "Op", p.id, p.version);
};
