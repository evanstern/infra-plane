// Spec 185 over the real memory service and the fake adapter: the memory miner files PENDING notes
// that cite their audit rows, a tainted note needs Open, a blocked one can only be dropped, and a
// dropped note's key stays quiet for 90 days. Synthetic data only (vm 900, demo-web).
import {
  type Actor,
  createAuditService,
  createMemoryService,
  createRetroMemory,
  createRetroRunner,
  createRetroService,
  type GuardPort,
  memoryMiner,
  parseRetroConfig,
  type RetroService,
} from "@infra-plane/core";
import { createMiniStore } from "@infra-plane/core/test/support";
import { describe, expect, it } from "vitest";
import { createFakeMemory } from "../src/index.js";

const operator = { kind: "operator", issuer: "https://idp.test", subject: "op-1" } as Actor;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const guard: GuardPort = {
  check: async (req) => {
    const decision = req.text.includes("BLOCK")
      ? "block"
      : req.text.includes("FLAG")
        ? "flag"
        : "pass";
    return {
      decision,
      reasons:
        decision === "pass" ? [] : [{ code: "instruction-in-data", message: "an instruction" }],
      spans: [],
      adapter: "test",
      ms: 0,
    };
  },
};

const setup = () => {
  let now = new Date("2026-12-14T06:00:00.000Z");
  const clock = () => now;
  const store = createMiniStore();
  const audit = createAuditService(store, clock, { readWindowSec: 0 });
  const port = createFakeMemory();
  const memory = createMemoryService({ port, clock, ttlDays: 180, audit, guard });
  const retroMemory = createRetroMemory({ service: memory, port });
  const { config } = parseRetroConfig({ IP_RETRO_MINERS: "memory" }, ["memory"]);
  const runner = createRetroRunner({
    store,
    clock,
    miners: [memoryMiner],
    config,
    memory: retroMemory,
  });
  const retro: RetroService = createRetroService({
    store,
    clock,
    runner,
    audit,
    inbox: { openResearch: async () => Promise.reject(new Error("unused")) },
    evalDrafts: { create: async () => Promise.reject(new Error("unused")) },
    memory: retroMemory,
  });
  const seed = async (n: number, value = "demo-node", gapHours = 20) => {
    for (let i = 0; i < n; i++) {
      await audit.record({
        actor: operator,
        surface: "ui",
        tool: "vm_start",
        target: { vmid: 900 },
        args: { node: value },
        outcome: "succeeded",
        kind: "change",
      });
      now = new Date(now.getTime() + gapHours * HOUR);
    }
  };
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  const run = async () => {
    const out = await runner.run(operator, "manual");
    if (out.state !== "complete") throw new Error("run did not complete");
    return out.run;
  };
  return { store, port, memory, retro, audit, seed, advance, run };
};

describe("retrospective memory miner over the fake memory adapter (spec 185)", () => {
  it("4 runs on 2 days file one pending note citing those rows; 3 runs file nothing", async () => {
    const t = setup();
    await t.seed(3);
    expect((await t.run()).proposals).toHaveLength(0);

    const u = setup();
    await u.seed(4);
    const run = await u.run();
    expect(run.proposals).toHaveLength(1);
    const p = run.proposals[0];
    const note = await u.port.get(p?.resultId as string);
    expect(note?.state).toBe("pending");
    expect(note?.provenance.proposer).toEqual({ kind: "miner", id: "memory" });
    expect(note?.provenance.auditSeqs.map((a) => a.seq).sort()).toEqual(
      (p?.evidence.map((e) => e.seq) ?? []).sort(),
    );
    expect(note?.provenance.tainted).toBe(false);
    expect((await u.port.counts()).accepted).toBe(0);
  });

  it("a secret-named field never produces a note", async () => {
    const t = setup();
    for (let i = 0; i < 6; i++) {
      await t.audit.record({
        actor: operator,
        surface: "ui",
        tool: "vm_start",
        target: { vmid: 900 },
        args: { password: "demo-pass", apiKey: "demo-key" },
        outcome: "succeeded",
        kind: "change",
      });
      t.advance(20 * HOUR);
    }
    expect((await t.run()).proposals).toHaveLength(0);
    expect((await t.port.counts()).pending).toBe(0);
  });

  it("a flagged note needs Open, through the retrospective page API and the memory service", async () => {
    const t = setup();
    await t.seed(4, "FLAG-node");
    const run = await t.run();
    const p = run.proposals[0];
    expect(p?.tainted).toBe(true);
    await expect(t.retro.accept(operator, run.id, "p1")).rejects.toMatchObject({
      code: "retro.needs_review",
    });
    await expect(
      t.memory.accept(operator, p?.resultId as string, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "memory.needs_review" });
    const done = await t.retro.accept(operator, run.id, "p1", { opened: true });
    expect(done.proposal.state).toBe("accepted");
    expect(done.undo?.token).toBeTruthy();
    expect((await t.port.counts()).accepted).toBe(1);
  });

  it("a blocked note can only be dropped, and dropping it from the page removes the note", async () => {
    const t = setup();
    await t.seed(4, "BLOCK-node");
    const run = await t.run();
    expect(run.proposals[0]?.blocked).toBe(true);
    await expect(t.retro.accept(operator, run.id, "p1", { opened: true })).rejects.toMatchObject({
      code: "memory.blocked",
    });
    const out = await t.retro.dismiss(operator, run.id, "p1");
    expect(out.proposal.state).toBe("dismissed");
    expect(await t.port.get(run.proposals[0]?.resultId as string)).toBeNull();
  });

  it("deciding on the memory page shows on the proposal, and Undo shows it open again", async () => {
    const t = setup();
    await t.seed(4);
    const run = await t.run();
    const id = run.proposals[0]?.resultId as string;
    const accepted = await t.memory.accept(operator, id, { expectedVersion: 1 });
    expect((await t.retro.get(operator, run.id)).proposals[0]?.state).toBe("accepted");
    await t.memory.undo(operator, id, accepted.undo?.token as string);
    expect((await t.retro.get(operator, run.id)).proposals[0]?.state).toBe("open");
    // The review page's own Accept is the note's Accept.
    await t.retro.accept(operator, run.id, "p1");
    expect((await t.port.get(id))?.state).toBe("accepted");
  });

  it("a dropped note's key is not proposed again for 90 days, then may be", async () => {
    const t = setup();
    await t.seed(4);
    const first = await t.run();
    await t.retro.dismiss(operator, first.id, "p1");
    t.advance(30 * DAY);
    await t.seed(4);
    expect((await t.run()).proposals).toHaveLength(0);
    t.advance(95 * DAY);
    await t.seed(4);
    expect((await t.run()).proposals).toHaveLength(1);
  });

  it("an accepted note's key is not proposed again", async () => {
    const t = setup();
    await t.seed(4);
    const first = await t.run();
    await t.retro.accept(operator, first.id, "p1");
    await t.seed(4);
    expect((await t.run()).proposals).toHaveLength(0);
  });
});
