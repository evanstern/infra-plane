// Spec 048 T003: the hygiene service: one host's view, the report rows and the key table across
// hosts (sorted by host count), staleness, and that nothing secret is in what it serves.
import { describe, expect, it } from "vitest";
import { createHostFactsStore, createHygieneService } from "../src/app/hygiene/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubHosts, FP_A, FP_B, factsOf, stubInventory } from "./support/stub-hosts.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const setup = (entities = ["vm:9001", "vm:9002", "vm:9003", "vm:9004"]) => {
  const store = createMiniStore();
  const records = createHostFactsStore(store);
  const port = createStubHosts(entities, () => NOW);
  const service = createHygieneService({
    store,
    port,
    inventory: stubInventory(),
    clock: () => NOW,
  });
  return { store, records, service };
};

describe("hygiene service entity()", () => {
  it("is unknown with no facts collected yet", async () => {
    const { service } = setup();
    const v = await service.entity("vm:9001");
    expect(v).toMatchObject({
      configured: true,
      entity: "vm:9001",
      name: "demo-web",
      state: "unknown",
      facts: null,
      lastAttempt: null,
    });
  });

  it("serves the latest good facts and derives the state", async () => {
    const { service, records } = setup();
    await records.append("vm:9002", {
      at: new Date(NOW.getTime() - HOUR),
      error: null,
      facts: factsOf("vm:9002", new Date(NOW.getTime() - HOUR), {
        updates: { pending: 3, security: 2, items: [], truncated: false },
      }),
    });
    const v = await service.entity("vm:9002");
    expect(v.state).toBe("security");
    expect(v.facts?.updates?.pending).toBe(3);
    expect(v.lastAttempt).toEqual({
      at: new Date(NOW.getTime() - HOUR).toISOString(),
      error: null,
    });
  });

  it("keeps showing the last good facts when the latest attempt failed, with the word", async () => {
    const { service, records } = setup();
    const good = new Date(NOW.getTime() - 5 * HOUR);
    await records.append("vm:9002", { at: good, error: null, facts: factsOf("vm:9002", good) });
    await records.append("vm:9002", {
      at: new Date(NOW.getTime() - HOUR),
      error: "unreachable",
      facts: null,
    });
    const v = await service.entity("vm:9002");
    expect(v.state).toBe("current");
    expect(v.lastAttempt?.error).toBe("unreachable");
    expect(v.facts?.collectedAt).toBe(good.toISOString());
  });

  it("is unknown once the last good facts are older than three days", async () => {
    const { service, records } = setup();
    const old = new Date(NOW.getTime() - 4 * DAY);
    await records.append("vm:9001", { at: old, error: null, facts: factsOf("vm:9001", old) });
    expect((await service.entity("vm:9001")).state).toBe("unknown");
  });

  it("refuses a key that is not vm:<vmid> or node:<name>", async () => {
    const { service } = setup();
    await expect(service.entity("stack:a/b")).rejects.toMatchObject({ code: "hygiene.bad_entity" });
    await expect(service.entity("vm:0")).rejects.toMatchObject({ code: "hygiene.bad_entity" });
    await expect(service.entity("")).rejects.toMatchObject({ code: "hygiene.bad_entity" });
  });
});

describe("hygiene service report()", () => {
  it("has a row for every target, worst first, with counts", async () => {
    const { service, records } = setup();
    const at = new Date(NOW.getTime() - HOUR);
    const put = (e: string, over = {}) =>
      records.append(e, { at, error: null, facts: factsOf(e, at, over) });
    await put("vm:9001", { updates: { pending: 12, security: 3, items: [], truncated: false } });
    await put("vm:9002", { reboot: { required: true, reason: "new kernel" } });
    await put("vm:9003");
    await records.append("vm:9004", { at, error: "unreachable", facts: null });
    const r = await service.report();
    expect(r.configured).toBe(true);
    expect(r.rows.map((x) => [x.name, x.state])).toEqual([
      ["demo-web", "security"],
      ["demo-db", "reboot"],
      ["demo-ci", "current"],
      ["demo-off", "unknown"],
    ]);
    expect(r.rows[0]).toMatchObject({
      entity: "vm:9001",
      updates: { pending: 12, security: 3 },
      accounts: 1,
      keys: 1,
      collectedAt: at.toISOString(),
    });
    expect(r.rows[1]?.reboot).toEqual({ required: true, reason: "new kernel" });
    expect(r.rows[3]).toMatchObject({
      updates: null,
      accounts: null,
      keys: null,
      collectedAt: null,
    });
    expect(r.rows[3]?.lastAttempt?.error).toBe("unreachable");
  });

  it("builds the key table across hosts, sorted by host count", async () => {
    const { service, records } = setup();
    const at = new Date(NOW.getTime() - HOUR);
    const key = (fingerprint: string, accounts: string[]) => ({
      fingerprint,
      type: "ssh-ed25519",
      comment: fingerprint === FP_A ? "admin@example.internal" : "deploy@example.internal",
      accounts,
    });
    await records.append("vm:9001", {
      at,
      error: null,
      facts: factsOf("vm:9001", at, {
        keys: [key(FP_B, ["root"]), key(FP_A, ["root", "opsuser"])],
      }),
    });
    await records.append("vm:9002", {
      at,
      error: null,
      facts: factsOf("vm:9002", at, { keys: [key(FP_A, ["opsuser"])] }),
    });
    await records.append("vm:9003", {
      at,
      error: null,
      facts: factsOf("vm:9003", at, { keys: [key(FP_A, ["root"])] }),
    });
    const r = await service.report();
    expect(r.keys.map((k) => [k.fingerprint, k.hostCount])).toEqual([
      [FP_A, 3],
      [FP_B, 1],
    ]);
    const shared = r.keys[0];
    expect(shared?.comment).toBe("admin@example.internal");
    expect(shared?.hosts.map((h) => h.entity)).toEqual(["vm:9001", "vm:9002", "vm:9003"]);
    expect(shared?.hosts[0]).toEqual({
      entity: "vm:9001",
      name: "demo-web",
      accounts: ["opsuser", "root"],
    });
  });

  it("is empty of rows when the source has no targets", async () => {
    const { service } = setup([]);
    expect(await service.report()).toEqual({ configured: true, rows: [], keys: [] });
  });

  it("serves only strict, secret-free shapes", async () => {
    const { service, records } = setup();
    const at = new Date(NOW.getTime() - HOUR);
    await records.append("vm:9001", { at, error: null, facts: factsOf("vm:9001", at) });
    const text = JSON.stringify([await service.report(), await service.entity("vm:9001")]);
    expect(text).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|ssh-ed25519 AAAA|\$6\$|\$y\$|passwordHash/);
  });
});

describe("hygiene service patchable (spec 063)", () => {
  const withActions = (patchEntities: string[]) => {
    const store = createMiniStore();
    return createHygieneService({
      store,
      port: createStubHosts(["vm:9001", "vm:9002"], () => NOW),
      inventory: stubInventory(),
      clock: () => NOW,
      actions: { targets: () => patchEntities.map((entity) => ({ entity })) },
    });
  };

  it("marks the hosts the actions port can patch, in the view and in the report rows", async () => {
    const service = withActions(["vm:9002"]);
    expect((await service.entity("vm:9002")).patchable).toBe(true);
    expect((await service.entity("vm:9001")).patchable).toBe(false);
    const rows = (await service.report()).rows;
    expect(rows.find((r) => r.entity === "vm:9002")?.patchable).toBe(true);
    expect(rows.find((r) => r.entity === "vm:9001")?.patchable).toBe(false);
  });

  it("leaves the field out when there is no actions port", async () => {
    const { service } = setup();
    expect("patchable" in (await service.entity("vm:9001"))).toBe(false);
  });
});
