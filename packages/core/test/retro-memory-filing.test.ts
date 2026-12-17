// Spec 185 T003: the runner files a memory-note finding as a PENDING note through the memory seam,
// and nothing in the miner or the runner can accept one. A stub memory records every call.
// Synthetic data only (vm 900, demo-web, example.internal).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MemoryNote } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { retrospectiveWeekly } from "../src/app/inbox/kinds/retrospective.js";
import { createInboxService } from "../src/app/inbox/service.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { RETRO_MINERS } from "../src/app/retrospective/index.js";
import type { RetroMemory } from "../src/app/retrospective/memory-filing.js";
import { memoryMiner } from "../src/app/retrospective/miners/memory.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { WordedFinding } from "../src/app/retrospective/wording.js";
import { ago, backupState } from "./support/inbox-fixtures.js";
import { createRig, operator, type Rig } from "./support/retro-fixtures.js";

const HOUR = 3_600_000;

const seed = async (rig: Rig) => {
  for (let i = 0; i < 4; i++) {
    await rig.row({ kind: "change", tool: "vm_start", args: { node: "demo-node" } });
    rig.advance(20 * HOUR);
  }
};

interface Stub extends RetroMemory {
  readonly proposed: { draft: unknown; ctx: unknown }[];
  readonly accepted: string[];
  readonly notes: Map<string, MemoryNote>;
}

const stub = (over: { fail?: boolean } = {}): Stub => {
  const notes = new Map<string, MemoryNote>();
  const proposed: { draft: unknown; ctx: unknown }[] = [];
  const accepted: string[] = [];
  return {
    proposed,
    accepted,
    notes,
    async propose(_actor, draft, ctx) {
      if (over.fail) throw new Error("memory is down");
      proposed.push({ draft, ctx });
      const id = `0000000000000000000000000${notes.size}`.slice(-26);
      const blocked = ctx.hold?.decision === "block";
      const note: MemoryNote = {
        id,
        state: "pending",
        title: draft.title,
        body: draft.body,
        tags: [...draft.tags],
        createdAt: "2026-12-17T00:00:00.000Z",
        expiresAt: null,
        version: 1,
        provenance: {
          proposer: ctx.proposer,
          auditSeqs: [...(ctx.auditSeqs ?? [])],
          tainted: ctx.hold !== undefined,
          verdicts: ctx.hold
            ? [
                {
                  decision: ctx.hold.decision,
                  reasons: [...ctx.hold.reasons],
                  spans: [],
                  adapter: "retrospective",
                  ms: 0,
                },
              ]
            : [],
        },
      };
      notes.set(id, note);
      return { note, review: blocked ? "blocked" : ctx.hold ? "needs-review" : "clean" };
    },
    async get(id) {
      return notes.get(id) ?? null;
    },
    async taggedKeys() {
      const keys = new Set<string>();
      for (const n of notes.values()) {
        for (const t of n.tags) if (t.startsWith("retro-key:")) keys.add(t.slice(10));
      }
      return keys;
    },
    async accept(_a, id) {
      accepted.push(id);
      throw new Error("the runner must never accept");
    },
    async drop(_a, id) {
      notes.delete(id);
      return { id, note: null, undo: null };
    },
  };
};

const setup = (memory: Stub | undefined, rig: Rig, wording?: () => WordedFinding) => {
  const { config } = parseRetroConfig({ IP_RETRO_MINERS: "memory" }, ["memory"]);
  return createRetroRunner({
    store: rig.store,
    clock: rig.clock,
    miners: [memoryMiner],
    config,
    ...(memory ? { memory } : {}),
    ...(wording ? { wording } : {}),
  });
};

describe("memory miner through the runner (spec 185 D1, D3, D4)", () => {
  it("is registered and enabled by id", () => {
    expect(RETRO_MINERS.map((m) => m.id)).toContain("memory");
  });

  it("files one PENDING note with provenance, proposer miner and the retro tags", async () => {
    const rig = createRig();
    await seed(rig);
    const memory = stub();
    const out = await setup(memory, rig).run(operator, "manual");
    if (out.state !== "complete") throw new Error("run");
    expect(out.run.proposals).toHaveLength(1);
    const p = out.run.proposals[0];
    expect(p?.state).toBe("open");
    expect(p?.resultId).toBe([...memory.notes.keys()][0]);
    const note = [...memory.notes.values()][0] as MemoryNote;
    expect(note.state).toBe("pending");
    expect(note.provenance.proposer).toEqual({ kind: "miner", id: "memory" });
    expect(note.provenance.auditSeqs).toHaveLength(4);
    expect(note.provenance.tainted).toBe(false);
    expect(note.tags.slice(0, 2)).toEqual(["retro", "usual-input"]);
    expect(note.tags[2]).toMatch(/^retro-key:/);
    expect(memory.accepted).toEqual([]);
  });

  it("counts the finding skipped when memory is off, and files nothing", async () => {
    const rig = createRig();
    await seed(rig);
    const out = await setup(undefined, rig).run(operator, "manual");
    if (out.state !== "complete") throw new Error("run");
    expect(out.run.proposals).toHaveLength(0);
    expect(out.run.skipped).toEqual({ "memory: memory-off": 1 });
  });

  it("a pending or accepted note carrying the retro-key tag is not filed again", async () => {
    const rig = createRig();
    await seed(rig);
    const memory = stub();
    const runner = setup(memory, rig);
    await runner.run(operator, "manual");
    // New rows later show the same pattern, so the finding has the same key.
    await seed(rig);
    const again = await setup(memory, rig).run(operator, "manual");
    if (again.state !== "complete") throw new Error("run");
    expect(again.run.found).toBe(1);
    expect(again.run.deduped).toBe(1);
    expect(again.run.proposals).toHaveLength(0);
    expect(memory.notes.size).toBe(1);
  });

  it("a dropped note's key is not proposed again within 90 days", async () => {
    const rig = createRig();
    await seed(rig);
    const memory = stub();
    const first = await setup(memory, rig).run(operator, "manual");
    if (first.state !== "complete") throw new Error("run");
    const id = first.run.proposals[0]?.resultId as string;
    await memory.drop(operator, id, { expectedVersion: 1 });
    rig.advance(30 * 24 * HOUR);
    await seed(rig);
    const again = await setup(memory, rig).run(operator, "manual");
    if (again.state !== "complete") throw new Error("run");
    expect(again.run.proposals).toHaveLength(0);
    expect(memory.notes.size).toBe(0);
  });

  it("a finding resting on a tainted turn files a tainted pending note", async () => {
    const rig = createRig();
    for (let i = 0; i < 4; i++) {
      await rig.row({
        kind: "change",
        tool: "vm_start",
        args: { node: "demo-node" },
        turnId: i === 1 ? "turn-bad" : `turn-${i}`,
      });
      rig.advance(20 * HOUR);
    }
    const memory = stub();
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "memory" }, ["memory"]);
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [memoryMiner],
      config,
      memory,
      turnTainted: (id) => id === "turn-bad",
    });
    const out = await runner.run(operator, "manual");
    if (out.state !== "complete") throw new Error("run");
    expect(out.run.proposals[0]?.tainted).toBe(true);
    const note = [...memory.notes.values()][0] as MemoryNote;
    expect(note.state).toBe("pending");
    expect(note.provenance.tainted).toBe(true);
    expect(note.provenance.verdicts[0]?.decision).toBe("flag");
  });

  it("a flagged wording files the note tainted; a blocked wording files it blocked", async () => {
    for (const blocked of [false, true]) {
      const rig = createRig();
      await seed(rig);
      const memory = stub();
      const wording = (): WordedFinding => ({
        title: "Usual input",
        body: "node is demo-node",
        by: "template",
        flagged: true,
        ...(blocked ? { blocked: true } : {}),
        reasons: ["The guard flagged this wording."],
      });
      const out = await setup(memory, rig, wording).run(operator, "manual");
      if (out.state !== "complete") throw new Error("run");
      const p = out.run.proposals[0];
      expect(p?.tainted).toBe(true);
      expect(p?.blocked === true).toBe(blocked);
      const note = [...memory.notes.values()][0] as MemoryNote;
      expect(note.provenance.tainted).toBe(true);
      expect(note.provenance.verdicts[0]?.decision).toBe(blocked ? "block" : "flag");
    }
  });

  it("counts a note that could not be filed and keeps the run", async () => {
    const rig = createRig();
    await seed(rig);
    const out = await setup(stub({ fail: true }), rig).run(operator, "manual");
    if (out.state !== "complete") throw new Error("run");
    expect(out.run.proposals).toHaveLength(0);
    expect(out.run.skipped).toEqual({ "memory: file-failed": 1 });
  });

  it("never calls accept: the runner's seam has none, and the sources do not mention it", async () => {
    const rig = createRig();
    await seed(rig);
    const memory = stub();
    await setup(memory, rig).run(operator, "manual");
    expect(memory.accepted).toEqual([]);
    const root = join(import.meta.dirname, "../src/app/retrospective");
    for (const f of ["miners/memory.ts", "runner.ts"]) {
      const text = readFileSync(join(root, f), "utf8");
      expect(text, f).not.toMatch(/\.accept\(/);
    }
    // The runner's dependency type is the filer, which has no accept.
    const filing = readFileSync(join(root, "memory-filing.ts"), "utf8");
    const filer = filing.slice(
      filing.indexOf("interface RetroMemoryFiler"),
      filing.indexOf("interface RetroMemoryDecider"),
    );
    expect(filer).not.toMatch(/\baccept\(/);
  });

  it("the service decides a memory-note proposal through the note's own accept and drop", async () => {
    const rig = createRig();
    await seed(rig);
    const memory = stub();
    // accept and drop that work, for the service
    const decider: RetroMemory = {
      ...memory,
      accept: async (_a, id, o) => ({
        id,
        note: {
          ...(memory.notes.get(id) as MemoryNote),
          state: "accepted",
          acceptedAt: rig.now.toISOString(),
          acceptedBy: "operator:x",
          version: o.expectedVersion + 1,
        },
        undo: { token: "tok", until: "2026-12-18T00:00:00.000Z" },
      }),
    };
    const accepted: string[] = [];
    const wrapped: RetroMemory = {
      ...decider,
      accept: async (a, id, o) => {
        accepted.push(id);
        const r = await decider.accept(a, id, o);
        if (r.note) memory.notes.set(id, r.note);
        return r;
      },
    };
    const runner = setup(memory, rig);
    const out = await runner.run(operator, "manual");
    if (out.state !== "complete") throw new Error("run");
    const svc = createRetroService({
      store: rig.store,
      clock: rig.clock,
      runner,
      audit: rig.audit,
      inbox: {
        openResearch: async () => {
          throw new Error("no");
        },
      },
      evalDrafts: {
        create: async () => {
          throw new Error("no");
        },
      },
      memory: wrapped,
    });
    const done = await svc.accept(operator, out.run.id, "p1");
    expect(done.proposal.state).toBe("accepted");
    expect(done.undo?.token).toBe("tok");
    expect(accepted).toHaveLength(1);
    // The state is read from the note: undo on the memory side shows as open again.
    const note = memory.notes.get(accepted[0] as string) as MemoryNote;
    memory.notes.set(note.id, { ...note, state: "pending", version: note.version + 1 });
    const view = await svc.get(operator, out.run.id);
    expect(view.proposals[0]?.state).toBe("open");
    const dismissed = await svc.dismiss(operator, out.run.id, "p1");
    expect(dismissed.proposal.state).toBe("dismissed");
    expect(memory.notes.size).toBe(0);
  });

  it("the Inbox item counts a memory-note proposal open only while its note is pending", async () => {
    const rig = createRig();
    await seed(rig);
    const memory = stub();
    await setup(memory, rig).run(operator, "manual");
    const note = [...memory.notes.values()][0] as MemoryNote;
    const items = async (pending: readonly MemoryNote[]) => {
      const inbox = createInboxService({
        store: rig.store,
        clock: rig.clock,
        hypervisorLabel: "Test hypervisor",
        backups: { state: () => backupState([]), refreshNow: async () => undefined },
        inventory: {
          snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }),
        },
        memory: { pending: async () => pending, expiring: async () => [] },
        kinds: [retrospectiveWeekly],
      });
      return (await inbox.list()).groups.flatMap((g) => g.items);
    };
    expect(await items([note])).toHaveLength(1);
    // Accepted or dropped on the memory page: no longer pending, so nothing is open here.
    expect(await items([])).toHaveLength(0);
  });
});
