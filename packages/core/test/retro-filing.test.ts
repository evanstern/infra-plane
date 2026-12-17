// Spec 177 T004: filing. One retrospective.weekly Inbox item per run, accept and dismiss by the
// operator only, tainted proposals opened before they can be accepted, and audit rows for the run
// and each decision. Synthetic rows only.
import { describe, expect, it } from "vitest";
import { createInboxService } from "../src/app/inbox/service.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import type { RetroRunRecord } from "../src/app/retrospective/record.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { Finding, RetrospectiveMiner } from "../src/app/retrospective/types.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { GateError } from "../src/domain/plan.js";
import { agent } from "./support/harness.js";
import { ago, backupState, HOUR } from "./support/inbox-fixtures.js";
import { createRig, operator } from "./support/retro-fixtures.js";

const QUESTIONS = [
  "how do I restore demo-web?",
  "restore demo-web from backup",
  "demo-web restore steps",
];

const finding = (
  key: string,
  tainted: boolean,
  seqs: { seq: number; hash: string }[],
): Finding => ({
  kind: "knowledge-gap",
  key,
  evidence: seqs,
  facts: { topic: key, questions: QUESTIONS.length },
  tainted,
  proposal: {
    title: `Add knowledge about ${key}`,
    body: "Questions went unanswered.",
    action: {
      kind: "research-item",
      conversationId: "urn:infra-plane:conversation:c1",
      question: QUESTIONS[0] as string,
      questions: QUESTIONS,
      sourcesSearched: ["docs"],
      abstainReason: "no-sources",
    },
  },
});

const miner: RetrospectiveMiner = {
  id: "fake",
  describe: "x",
  mine: (w) => {
    const rows = w.rows.map((r) => ({ seq: r.seq, hash: r.hash }));
    return [finding("clean", false, rows.slice(0, 1)), finding("odd", true, rows.slice(1, 3))];
  },
};

const setup = async () => {
  const rig = createRig();
  const { config } = parseRetroConfig({ IP_RETRO_MINERS: "fake" }, ["fake"]);
  const { retrospectiveWeekly, retrospectiveStopped } = await import(
    "../src/app/inbox/kinds/retrospective.js"
  );
  const { researchOpen } = await import("../src/app/inbox/kinds/research-open.js");
  const inbox = createInboxService({
    store: rig.store,
    clock: rig.clock,
    hypervisorLabel: "Test hypervisor",
    backups: { state: () => backupState([]), refreshNow: async () => undefined },
    inventory: {
      snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }),
    },
    kinds: [retrospectiveWeekly, retrospectiveStopped, researchOpen],
  });
  const created: unknown[] = [];
  let service: ReturnType<typeof createRetroService>;
  const runner = createRetroRunner({
    store: rig.store,
    clock: rig.clock,
    miners: [miner],
    config,
    onRun: (r, a) => service.auditRun(r, a),
  });
  service = createRetroService({
    store: rig.store,
    clock: rig.clock,
    runner,
    audit: rig.audit,
    inbox,
    evalDrafts: {
      create: async (_a, req) => {
        created.push(req);
        return { id: "urn:infra-plane:eval-case-draft:d1" } as never;
      },
    },
  });
  const audits = async (): Promise<AuditEntry[]> =>
    (await rig.store.query<AuditEntry>("audit", {}, { limit: 200 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  return { rig, inbox, service, runner, audits, created };
};

const fill = async (rig: Awaited<ReturnType<typeof setup>>["rig"]) => {
  for (let i = 0; i < 4; i++) await rig.row();
  rig.advance(1000);
};

const completeRun = async (s: Awaited<ReturnType<typeof setup>>): Promise<RetroRunRecord> => {
  await fill(s.rig);
  const out = await s.service.runNow(operator);
  if (out.state !== "complete") throw new Error(out.state);
  return out.run;
};

describe("retro filing", () => {
  it("files one Inbox item listing the proposals with their audit rows, none accepted", async () => {
    const s = await setup();
    const run = await completeRun(s);
    expect(run.proposals.map((p) => p.state)).toEqual(["open", "open"]);
    const list = await s.inbox.list();
    const items = list.groups
      .flatMap((g) => g.items)
      .filter((i) => i.kind === "retrospective.weekly");
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item?.title).toContain("2 proposals");
    expect(item?.group).toBe("when-you-can");
    expect(item?.pill.state).toBe("needs-review");
    const facts = item?.evidence.map((e) => e.fact) ?? [];
    const first = run.proposals[0]?.evidence[0];
    expect(facts[0]).toContain(`#${first?.seq} ${first?.hash.slice(0, 8)}`);
    expect(facts.some((f) => f.startsWith("Needs your review: "))).toBe(true);
    expect(item?.action.href).toContain(encodeURIComponent(run.id));
  });

  it("accepts an untainted proposal in one confirmation and opens a research item", async () => {
    const s = await setup();
    const run = await completeRun(s);
    const clean = run.proposals.find((p) => !p.tainted);
    const out = await s.service.accept(operator, run.id, clean?.id as string);
    expect(out.proposal.state).toBe("accepted");
    expect(out.proposal.resultId).toContain("research.open:");
    const list = await s.inbox.list();
    const research = list.groups.flatMap((g) => g.items).find((i) => i.kind === "research.open");
    const asked = research?.evidence.filter((e) => e.fact.startsWith("Asked: ")) ?? [];
    expect(asked).toHaveLength(QUESTIONS.length);
  });

  it("refuses a tainted proposal until its preview was opened", async () => {
    const s = await setup();
    const run = await completeRun(s);
    const odd = run.proposals.find((p) => p.tainted) as { id: string };
    await expect(s.service.accept(operator, run.id, odd.id)).rejects.toMatchObject({
      code: "retro.needs_review",
    });
    const still = await s.service.get(operator, run.id);
    expect(still.proposals.find((p) => p.id === odd.id)?.state).toBe("open");
    const ok = await s.service.accept(operator, run.id, odd.id, { opened: true });
    expect(ok.proposal.state).toBe("accepted");
  });

  it("leaves accepting and dismissing to an operator", async () => {
    const s = await setup();
    const run = await completeRun(s);
    for (const who of [agent, { kind: "system" } as const, { kind: "anonymous" } as const]) {
      await expect(s.service.accept(who, run.id, "p1")).rejects.toBeInstanceOf(GateError);
      await expect(s.service.dismiss(who, run.id, "p1")).rejects.toBeInstanceOf(GateError);
    }
    await expect(s.service.list(agent)).rejects.toBeInstanceOf(GateError);
  });

  it("refuses to decide a proposal twice", async () => {
    const s = await setup();
    const run = await completeRun(s);
    await s.service.dismiss(operator, run.id, "p1");
    await expect(s.service.dismiss(operator, run.id, "p1")).rejects.toMatchObject({
      code: "retro.not_open",
    });
    await expect(s.service.accept(operator, run.id, "p1")).rejects.toMatchObject({
      code: "retro.not_open",
    });
  });

  it("audits the run with counts and each decision with the key and the evidence seqs", async () => {
    const s = await setup();
    const run = await completeRun(s);
    const p = run.proposals.find((x) => x.tainted);
    await s.service.dismiss(operator, run.id, run.proposals.find((x) => !x.tainted)?.id as string);
    await s.service.accept(operator, run.id, p?.id as string, { opened: true });
    const rows = (await s.audits()).filter((r) => r.tool.startsWith("retrospective."));
    expect(rows.map((r) => r.tool)).toEqual([
      "retrospective.run",
      "retrospective.dismiss",
      "retrospective.accept",
    ]);
    expect(rows[0]?.args).toMatchObject({ rowsRead: 4, proposed: 2, tainted: 1, found: 2 });
    expect(rows[2]?.args).toMatchObject({
      findingKey: "fake:odd",
      evidenceSeqs: p?.evidence.map((e) => e.seq),
    });
    expect(rows[2]?.actorKey).toContain("operator:");
  });

  it("drops the item from the Inbox once every proposal is decided", async () => {
    const s = await setup();
    const run = await completeRun(s);
    await s.service.dismiss(operator, run.id, "p1");
    await s.service.dismiss(operator, run.id, "p2");
    const items = (await s.inbox.list()).groups.flatMap((g) => g.items);
    expect(items.filter((i) => i.kind === "retrospective.weekly")).toEqual([]);
  });

  it("files a Cannot wait item for a broken chain until a clean run follows", async () => {
    const s = await setup();
    await fill(s.rig);
    const bad = (await s.audits())[1] as AuditEntry;
    s.rig.store.seed("audit", { ...bad, args: { altered: true } });
    const out = await s.service.runNow(operator);
    expect(out.state).toBe("stopped");
    const items = (await s.inbox.list()).groups.flatMap((g) => g.items);
    const stopped = items.find((i) => i.kind === "retrospective.stopped");
    expect(stopped?.group).toBe("cannot-wait");
    expect(stopped?.evidence[0]?.fact).toContain("did not verify");
    expect(items.some((i) => i.kind === "retrospective.weekly")).toBe(false);
    const rows = (await s.audits()).filter((r) => r.tool === "retrospective.run");
    expect(rows[0]?.outcome).toBe("failed");
  });
});

describe("retro schedule", () => {
  it("runs at the configured slot once, and not before or with no miner", async () => {
    const { createRetroTick } = await import("../src/app/retrospective/schedule.js");
    const calls: string[] = [];
    let now = new Date("2026-12-13T12:00:00.000Z"); // a Sunday
    const runner = {
      run: async (_a: unknown, t: string) => {
        calls.push(t);
        return { state: "disabled" } as const;
      },
    };
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "fake" }, ["fake"]);
    const tick = createRetroTick({ runner, config, timeZone: "UTC", clock: () => now });
    await tick.tick(); // arms the next slot: Monday 06:00
    now = new Date("2026-12-14T05:59:00.000Z");
    await tick.tick();
    expect(calls).toEqual([]);
    now = new Date("2026-12-14T06:00:30.000Z");
    await tick.tick();
    await tick.tick();
    expect(calls).toEqual(["schedule"]);
    now = new Date("2026-12-21T06:00:30.000Z");
    await tick.tick();
    expect(calls).toEqual(["schedule", "schedule"]);

    const off = parseRetroConfig({}, ["fake"]).config;
    const idle = createRetroTick({ runner, config: off, timeZone: "UTC", clock: () => now });
    await idle.tick();
    await idle.tick();
    expect(calls).toHaveLength(2);
  });
});

describe("retro service with a caller that audits", () => {
  it("writes no row for a manual run, accept or dismiss, only for a scheduled run", async () => {
    const rig = createRig();
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "fake" }, ["fake"]);
    let service: ReturnType<typeof createRetroService>;
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [miner],
      config,
      onRun: (r, a) => service.auditRun(r, a),
    });
    service = createRetroService({
      store: rig.store,
      clock: rig.clock,
      runner,
      audit: rig.audit,
      inbox: { openResearch: async () => ({ item: { id: "research.open:x" } }) as never },
      evalDrafts: { create: async () => ({ id: "d" }) as never },
      auditedByCaller: true,
    });
    for (let i = 0; i < 4; i++) await rig.row();
    rig.advance(1000);
    const out = await service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    await service.dismiss(operator, out.run.id, "p1");
    const rows = (await rig.store.query<AuditEntry>("audit", {}, { limit: 100 })).items;
    expect(rows.filter((r) => r.tool.startsWith("retrospective."))).toEqual([]);
    await rig.row();
    rig.advance(1000);
    await runner.run({ kind: "system" }, "schedule");
    const after = (await rig.store.query<AuditEntry>("audit", {}, { limit: 100 })).items;
    expect(after.filter((r) => r.tool === "retrospective.run")).toHaveLength(1);
  });
});
