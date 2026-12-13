// T082 (US5, FR-017, FR-019, SC-005): the real audit service over the Postgres store. Filters by
// time range, actorKey, vmid, outcome and planId run in the store; pages are newest first with no
// duplicates or gaps; the chain verifies across legacy and new entries; and a row altered directly
// in Postgres by a superuser is detected at its seq.
import {
  type Actor,
  type AuditBody,
  type AuditEntry,
  type AuditOutcome,
  actorKeyOf,
  computeHash,
  createAuditService,
  GENESIS_HASH,
  queryAudit,
  type RecordStorePort,
} from "@infra-plane/core";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostgresStore, migrate } from "../src/index.js";

/**
 * How an attacker with superuser rights alters one audit row. The append-only trigger blocks a
 * plain UPDATE, so the attack disables every trigger on `records` first and re-enables them after.
 * Run as three separate statements; $1 is the `seq` of the row to alter. The demo tamper script
 * mirrors this exactly.
 */
export const TAMPER_SQL = [
  "ALTER TABLE records DISABLE TRIGGER ALL",
  `UPDATE records SET body = jsonb_set(body, '{outcome}', '"succeeded"') WHERE type = 'audit' AND seq = $1`,
  "ALTER TABLE records ENABLE TRIGGER ALL",
] as const;

const BASE = Date.parse("2026-03-01T00:00:00.000Z");
const SEC = 1000;

const operator: Actor = {
  kind: "operator",
  issuer: "https://id.example.internal",
  subject: "op-1",
};
const agentA: Actor = { kind: "agent", keyId: "key-a" };
const agentB: Actor = { kind: "agent", keyId: "key-b" };
const ACTORS = [operator, agentA, agentB, { kind: "system" }] as const satisfies readonly Actor[];
const OUTCOMES: readonly AuditOutcome[] = ["allowed", "succeeded", "refused", "failed"];
const VMIDS = [9001, 9002, null] as const;

/** One legacy entry (no actorKey / vmid) plus this many new ones. */
const NEW_ENTRIES = 60;

let container: StartedPostgreSqlContainer;
let url: string;
let store: RecordStorePort;
let entries: AuditEntry[];

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
  url = container.getConnectionUri();
  await migrate(url);
  store = createPostgresStore({ connectionString: url });

  // seq 0: an entry written before actorKey and vmid existed, hashed without them.
  await store.append<AuditEntry>("audit", () => {
    const at = new Date(BASE);
    const body: AuditBody = {
      id: "urn:infra-plane:audit:legacy-0",
      version: 1,
      createdAt: at,
      seq: 0,
      at,
      actor: operator,
      surface: "ui",
      tool: "inventory.read",
      target: null,
      args: {},
      planId: null,
      outcome: "succeeded",
      reason: null,
      prevHash: GENESIS_HASH,
    };
    return { ...body, hash: computeHash(body) };
  });

  // Every record gets its own second, so newest-first order is exactly seq-descending.
  let tick = 0;
  const audit = createAuditService(store, () => new Date(BASE + ++tick * SEC));
  for (let i = 0; i < NEW_ENTRIES; i++) {
    const vmid = VMIDS[i % VMIDS.length] ?? null;
    await audit.record({
      actor: ACTORS[i % ACTORS.length] ?? operator,
      surface: i % 2 === 0 ? "ui" : "mcp",
      tool: `tool-${i}`,
      kind: i % 3 === 0 ? "read" : "change",
      target: vmid === null ? null : { vmid },
      args: { i },
      planId: i % 5 === 0 ? `plan-${i % 3}` : null,
      outcome: OUTCOMES[i % OUTCOMES.length] ?? "succeeded",
      reason: null,
    });
  }

  entries = [];
  let cursor: string | null = null;
  do {
    const page = await store.export("audit", cursor);
    entries.push(...(page.items as AuditEntry[]));
    cursor = page.nextCursor;
  } while (cursor !== null);
}, 120_000);

afterAll(async () => {
  await store?.close();
  await container?.stop();
});

/** Every matching entry, newest first, following cursors. */
const all = async (filter: Parameters<typeof queryAudit>[1], limit = 50): Promise<AuditEntry[]> => {
  const out: AuditEntry[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await queryAudit(store, filter, { limit, ...(cursor ? { cursor } : {}) });
    out.push(...page.items);
    if (page.nextCursor === null) return out;
    cursor = page.nextCursor;
  }
};

const seqs = (xs: readonly AuditEntry[]) => xs.map((e) => e.seq);
const expectedSeqs = (pred: (e: AuditEntry) => boolean) =>
  seqs(entries.filter(pred)).sort((a, b) => b - a);

describe("audit query over Postgres", () => {
  it("writes actorKey and vmid on new entries, not on the legacy one", () => {
    expect(entries).toHaveLength(NEW_ENTRIES + 1);
    expect(entries[0]?.actorKey).toBeUndefined();
    expect(entries[0]?.vmid).toBeUndefined();
    expect(entries[1]).toMatchObject({ actorKey: actorKeyOf(ACTORS[0]), vmid: 9001 });
    expect(entries[3]).toMatchObject({ vmid: null });
    // `at` survives the JSON round trip as the same instant.
    expect(new Date(entries[1]?.at as unknown as string).toISOString()).toBe(
      new Date(BASE + SEC).toISOString(),
    );
  });

  it("filters by time range (inclusive)", async () => {
    const from = new Date(BASE + 10 * SEC);
    const to = new Date(BASE + 19 * SEC);
    const got = await all({ from, to });
    expect(seqs(got)).toEqual([19, 18, 17, 16, 15, 14, 13, 12, 11, 10]);
  });

  it("filters by actorKey", async () => {
    const key = actorKeyOf(agentA);
    const got = await all({ actor: key });
    expect(got.length).toBeGreaterThan(0);
    expect(seqs(got)).toEqual(expectedSeqs((e) => e.actorKey === key));
    // The legacy entry has no actorKey, so the operator key matches new entries only.
    const op = await all({ actor: actorKeyOf(operator) });
    expect(seqs(op)).not.toContain(0);
    expect(seqs(op)).toEqual(expectedSeqs((e) => e.actorKey === actorKeyOf(operator)));
  });

  it("filters by vmid", async () => {
    const got = await all({ vmid: 9002 });
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((e) => e.vmid === 9002)).toBe(true);
    expect(seqs(got)).toEqual(expectedSeqs((e) => e.vmid === 9002));
  });

  it("filters by outcome", async () => {
    const got = await all({ outcome: "refused" });
    expect(got.length).toBeGreaterThan(0);
    expect(seqs(got)).toEqual(expectedSeqs((e) => e.outcome === "refused"));
  });

  it("filters by kind; the legacy entry has none and matches neither", async () => {
    const changes = await all({ kind: "change" });
    expect(changes.length).toBeGreaterThan(0);
    expect(seqs(changes)).toEqual(expectedSeqs((e) => e.kind === "change"));
    const reads = await all({ kind: "read" });
    expect(reads.length).toBeGreaterThan(0);
    expect(seqs(reads)).toEqual(expectedSeqs((e) => e.kind === "read"));
    expect([...seqs(changes), ...seqs(reads)]).not.toContain(0);
  });

  it("filters by planId", async () => {
    const got = await all({ planId: "plan-0" });
    expect(got.length).toBeGreaterThan(0);
    expect(seqs(got)).toEqual(expectedSeqs((e) => e.planId === "plan-0"));
  });

  it("combines filters", async () => {
    const key = actorKeyOf(agentB);
    const got = await all({ actor: key, outcome: "refused" });
    expect(seqs(got)).toEqual(expectedSeqs((e) => e.actorKey === key && e.outcome === "refused"));
  });

  it("pages newest first with no duplicates or gaps", async () => {
    const got = await all({}, 7);
    expect(seqs(got)).toEqual(seqs(entries).reverse());
    expect(new Set(got.map((e) => e.id)).size).toBe(entries.length);
  });

  it("verifies intact across legacy and new entries", async () => {
    expect(await createAuditService(store).verify()).toEqual({ intact: true });
  });

  it("detects a row altered directly in Postgres by a superuser (SC-005)", async () => {
    const victim = entries.find((e) => e.seq > 20 && e.outcome === "refused");
    if (!victim) throw new Error("no refused entry past seq 20");
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      // A plain UPDATE is still blocked by the append-only trigger.
      await expect(client.query(TAMPER_SQL[1], [victim.seq])).rejects.toThrow(/append-only/);
      await client.query(TAMPER_SQL[0]);
      const res = await client.query(TAMPER_SQL[1], [victim.seq]);
      await client.query(TAMPER_SQL[2]);
      expect(res.rowCount).toBe(1);
    } finally {
      await client.end();
    }
    expect(await createAuditService(store).verify()).toEqual({
      intact: false,
      firstBrokenSeq: victim.seq,
      reason: `hash at seq ${victim.seq} does not match content`,
    });
  });
});
