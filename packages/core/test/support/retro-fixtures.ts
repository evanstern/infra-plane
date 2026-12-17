// Fixtures for the retrospective tests (spec 177): audit rows written through the real audit
// service so their hashes chain, and a clock a test can move. Synthetic data only.
import { type AuditEntry, createAuditService } from "../../src/index.js";
import { createMiniStore, type MiniStore } from "./mini-store.js";

export const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
export const system = { kind: "system" } as const;

export interface Rig {
  readonly store: MiniStore;
  now: Date;
  readonly clock: () => Date;
  readonly audit: ReturnType<typeof createAuditService>;
  /** Writes an audit row at the current clock. */
  row(
    over?: Partial<Parameters<ReturnType<typeof createAuditService>["record"]>[0]>,
  ): Promise<AuditEntry>;
  advance(ms: number): void;
}

export const createRig = (start = new Date("2026-12-14T06:00:00.000Z")): Rig => {
  const store = createMiniStore();
  const rig: Rig = {
    store,
    now: start,
    clock: () => rig.now,
    audit: createAuditService(store, () => rig.now, { readWindowSec: 0 }),
    row: (over = {}) =>
      rig.audit.record({
        actor: operator,
        surface: "chat",
        tool: "vm_status",
        target: { vmid: 900 },
        outcome: "succeeded",
        kind: "read",
        ...over,
      }),
    advance: (ms) => {
      rig.now = new Date(rig.now.getTime() + ms);
    },
  };
  return rig;
};
