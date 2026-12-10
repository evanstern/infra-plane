// The real write gate against real PostgreSQL and the fake hypervisor (T055, SC-004).
import {
  type ApprovalRecord,
  createAuditService,
  createGate,
  type Gate,
  type GateCaller,
  isGateError,
  type PlanRecord,
  type RecordStorePort,
  type RecordType,
  type StoredRecord,
} from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPostgresStore, migrate } from "../src/index.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const caller: GateCaller = { actor: operator, surface: "ui" };

let container: StartedPostgreSqlContainer;
let url: string;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
  url = container.getConnectionUri();
  await migrate(url);
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

async function sql(text: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query(text);
  } finally {
    await c.end();
  }
}

interface Rig {
  store: RecordStorePort;
  gate: Gate;
  /** Reboots the fake hypervisor actually received. */
  reboots: () => number;
  /** From now on, the first `n` target-counter reads (the drift reads) wait for each other. */
  arm(n: number): void;
  setNow(d: Date): void;
}

let rig: Rig;

beforeEach(async () => {
  await sql("TRUNCATE records");
  const real = createPostgresStore({ connectionString: url });
  let barrier: { n: number; arrived: number; open: () => void; opened: Promise<void> } | null =
    null;
  // Only the drift read (store.get, outside a transaction) passes through the barrier; the
  // claim reads through tx, so both appliers have read the counter before either claims.
  const store: RecordStorePort = {
    ...real,
    get: async <T extends StoredRecord>(type: RecordType, id: string) => {
      const r = await real.get<T>(type, id);
      const b = barrier;
      if (type === "target-counter" && b) {
        b.arrived++;
        if (b.arrived >= b.n) b.open();
        await b.opened;
      }
      return r;
    },
  };
  const fake = createFakeHypervisor({ taskDelayMs: 10 });
  let reboots = 0;
  const hypervisor = {
    ...fake,
    reboot: async (...a: Parameters<typeof fake.reboot>) => {
      reboots++;
      return fake.reboot(...a);
    },
  };
  let now = new Date();
  const gate = createGate({
    store,
    hypervisor,
    audit: createAuditService(store),
    adapter: "fake",
    clock: () => now,
    pollMs: 5,
  });
  rig = {
    store: real,
    gate,
    reboots: () => reboots,
    arm: (n) => {
      let open: () => void = () => undefined;
      const opened = new Promise<void>((r) => {
        open = r;
      });
      barrier = { n, arrived: 0, open, opened };
    },
    setNow: (d) => {
      now = d;
    },
  };
});

afterEach(async () => {
  await rig.gate.idle();
  await rig.store.close();
});

const approvedReboot = async (vmid: number): Promise<PlanRecord> => {
  const p = await rig.gate.planChange(caller, { action: "vm.reboot", vmid });
  return rig.gate.approve(operator, "Op", p.id, p.version);
};

const code = (r: PromiseSettledResult<unknown>): string | null =>
  r.status === "fulfilled" ? null : isGateError(r.reason) ? r.reason.code : String(r.reason);

describe("write gate on PostgreSQL", () => {
  it("(a) the same approved plan applied twice concurrently is claimed once", async () => {
    const p = await approvedReboot(9001);
    rig.arm(2);
    const res = await Promise.allSettled([
      rig.gate.applyChange(caller, p.id),
      rig.gate.applyChange(caller, p.id),
    ]);
    const refusals = res.map(code).filter((c) => c !== null);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(["already_claimed", "already_applied"]).toContain(refusals[0]);
    await rig.gate.idle();
    expect(rig.reboots()).toBe(1);
    const final = await rig.gate.getPlan(p.id);
    expect(final).toMatchObject({ status: "applied", outcome: "succeeded" });
  });

  it("(b) two approved plans on one VM applied concurrently: exactly one runs", async () => {
    const a = await approvedReboot(9001);
    const b = await approvedReboot(9001);
    rig.arm(2);
    const res = await Promise.allSettled([
      rig.gate.applyChange(caller, a.id),
      rig.gate.applyChange(caller, b.id),
    ]);
    await rig.gate.idle();
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.map(code).filter((c) => c !== null)).toEqual(["invalid"]);
    expect(rig.reboots()).toBe(1);
    const statuses = [(await rig.gate.getPlan(a.id)).status, (await rig.gate.getPlan(b.id)).status];
    expect(statuses.sort()).toEqual(["applied", "invalid"]);
  });

  it("(c) the same race when the counter row does not exist yet", async () => {
    const a = await approvedReboot(9002);
    const b = await approvedReboot(9002);
    await sql("DELETE FROM records WHERE type = 'target-counter'");
    rig.arm(2);
    const res = await Promise.allSettled([
      rig.gate.applyChange(caller, a.id),
      rig.gate.applyChange(caller, b.id),
    ]);
    await rig.gate.idle();
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.map(code).filter((c) => c !== null)).toEqual(["invalid"]);
    expect(rig.reboots()).toBe(1);
    const counters = await rig.store.query<{
      id: string;
      version: number;
      createdAt: Date;
      value: number;
    }>("target-counter", {}, { limit: 10 });
    expect(counters.items.map((c) => c.value)).toEqual([1]);
  });

  it("(d) expiry survives the PostgreSQL round trip", async () => {
    const t0 = new Date();
    rig.setNow(t0);
    const pending = await rig.gate.planChange(caller, { action: "vm.reboot", vmid: 9001 });
    const approved = await approvedReboot(9002);
    expect(Date.parse(pending.expiresAt)).toBe(t0.getTime() + 15 * 60_000);
    expect((await rig.gate.getPlan(pending.id)).status).toBe("pending");
    expect((await rig.gate.getPlan(pending.id)).expiresAt).toBe(pending.expiresAt);

    rig.setNow(new Date(t0.getTime() + 15 * 60_000 + 1));
    expect((await rig.gate.getPlan(pending.id)).status).toBe("expired");
    await expect(rig.gate.applyChange(caller, approved.id)).rejects.toMatchObject({
      code: "expired",
    });
    await expect(rig.gate.applyChange(caller, pending.id)).rejects.toMatchObject({
      code: "expired",
    });
    expect(rig.reboots()).toBe(0);
  });

  it("(e) approve writes the plan and one approval atomically", async () => {
    const p = await rig.gate.planChange(caller, { action: "vm.reboot", vmid: 9001 });
    const res = await Promise.allSettled([
      rig.gate.approve(operator, "Op", p.id, p.version),
      rig.gate.approve(operator, "Op", p.id, p.version),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.map(code).filter((c) => c !== null)[0]).toMatch(/^(stale_version|not_pending)$/);

    const plan = await rig.gate.getPlan(p.id);
    const approvals = await rig.store.query<ApprovalRecord>(
      "approval",
      { where: { planId: p.id } },
      { limit: 10 },
    );
    expect(plan.status).toBe("approved");
    expect(approvals.items).toHaveLength(1);
    expect(plan.approvalId).toBe(approvals.items[0]?.id);
    expect(approvals.items[0]).toMatchObject({ decision: "approve", planVersion: p.version });
  });

  it("(e) a refused approve writes no approval row", async () => {
    const p = await rig.gate.planChange(caller, { action: "vm.reboot", vmid: 9001 });
    await expect(rig.gate.approve(operator, "Op", p.id, p.version + 5)).rejects.toMatchObject({
      code: "stale_version",
    });
    const approvals = await rig.store.query("approval", {}, { limit: 10 });
    expect(approvals.items).toHaveLength(0);
    expect((await rig.gate.getPlan(p.id)).status).toBe("pending");
  });
});
