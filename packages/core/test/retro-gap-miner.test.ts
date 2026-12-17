// Spec 177 T005: the knowledge-gap miner. Synthetic questions only (demo-web, vm 900).
import { describe, expect, it } from "vitest";
import { researchOpen } from "../src/app/inbox/kinds/research-open.js";
import { retrospectiveWeekly } from "../src/app/inbox/kinds/retrospective.js";
import { createInboxService } from "../src/app/inbox/service.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { knowledgeGapMiner, termsOf } from "../src/app/retrospective/miners/knowledge-gaps.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { MinerContext } from "../src/app/retrospective/types.js";
import { readAuditWindow } from "../src/app/retrospective/window.js";
import type { SentenceEntry } from "../src/domain/answer.js";
import { ago, backupState, HOUR } from "./support/inbox-fixtures.js";
import { makeAnswer, seedTurn } from "./support/retro-answers.js";
import { createRig, operator } from "./support/retro-fixtures.js";

const ctxOf = (
  rig: ReturnType<typeof createRig>,
  over: Partial<MinerContext> = {},
): MinerContext => ({
  now: rig.now,
  records: { get: (t, id) => rig.store.get(t, id) },
  gapMinQuestions: 3,
  ...over,
});

const windowOf = async (rig: ReturnType<typeof createRig>) => {
  const r = await readAuditWindow(rig.store, { anchor: null, now: rig.now, windowDays: 7 });
  if (!r.ok || !r.window) throw new Error("no window");
  return r.window;
};

const RESTORE = [
  "How do I restore demo-web from backup?",
  "restore demo-web backup steps",
  "Where is the restore procedure for demo-web backups?",
];

describe("termsOf", () => {
  it("drops stop words, short words and numbers, and a plural s", () => {
    expect(termsOf("How do I restore the backups of vm 900 at example.internal?").sort()).toEqual(
      ["backup", "example", "internal", "restore"].sort(),
    );
  });
});

describe("knowledge-gap miner", () => {
  it("proposes a gap for three abstained questions on one topic, citing each turn's row", async () => {
    const rig = createRig();
    const rows = [];
    for (const q of RESTORE) rows.push(await seedTurn(rig, makeAnswer({ question: q })));
    rig.advance(1000);
    const found = await knowledgeGapMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found).toHaveLength(1);
    const f = found[0];
    expect(f?.kind).toBe("knowledge-gap");
    expect(f?.evidence).toEqual(rows.map((r) => ({ seq: r.seq, hash: r.hash })));
    expect(f?.facts).toMatchObject({
      questions: 3,
      abstained: 3,
      unsupported: 0,
      sources: ["docs"],
    });
    expect(f?.proposal.title).toMatch(/^Add knowledge about /);
    expect(f?.proposal.action).toMatchObject({
      kind: "research-item",
      sourcesSearched: ["docs"],
      abstainReason: "no-hits",
    });
    const action = f?.proposal.action as { questions?: string[] } | undefined;
    expect(action?.questions).toHaveLength(3);
    expect(f?.tainted).toBe(false);
  });

  it("needs the configured number of questions, and ignores supported answers", async () => {
    const rig = createRig();
    await seedTurn(rig, makeAnswer({ question: RESTORE[0] as string }));
    await seedTurn(rig, makeAnswer({ question: RESTORE[1] as string }));
    await seedTurn(
      rig,
      makeAnswer({
        question: RESTORE[2] as string,
        state: "answered",
        abstainReason: null,
        sentences: [
          {
            index: 0,
            text: "It is in the runbook [S1].",
            uncited: false,
            droppedMarkers: 0,
            heading: false,
            provenance: null,
            citations: [
              {
                handle: "S1",
                level1: "pass",
                level2: "n/a",
                level3: "supported",
                level3Reason: null,
              },
            ],
          },
        ],
      }),
    );
    rig.advance(1000);
    expect(await knowledgeGapMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
    const two = await knowledgeGapMiner.mine(
      await windowOf(rig),
      ctxOf(rig, { gapMinQuestions: 2 }),
    );
    expect(two).toHaveLength(1);
  });

  it("counts an answer with an unsupported citation, and splits by sources searched", async () => {
    const rig = createRig();
    const unsupportedSentence: SentenceEntry = {
      index: 0,
      text: "See the runbook [S1].",
      uncited: false,
      droppedMarkers: 0,
      heading: false,
      provenance: null,
      citations: [
        { handle: "S1", level1: "pass", level2: "n/a", level3: "unsupported", level3Reason: null },
      ],
    };
    await seedTurn(rig, makeAnswer({ question: RESTORE[0] as string }));
    await seedTurn(rig, makeAnswer({ question: RESTORE[1] as string }));
    await seedTurn(
      rig,
      makeAnswer({
        question: RESTORE[2] as string,
        state: "answered",
        abstainReason: null,
        sentences: [unsupportedSentence],
      }),
    );
    // Same topic, a different source set: its own group, too small on its own.
    await seedTurn(
      rig,
      makeAnswer({
        question: "restore demo-web backup",
        sources: { routed: ["wiki"], timedOut: [], failed: [] },
      }),
    );
    rig.advance(1000);
    const found = await knowledgeGapMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found).toHaveLength(1);
    expect(found[0]?.facts).toMatchObject({ abstained: 2, unsupported: 1 });
  });

  it("marks the finding tainted when a source turn was a tainted one", async () => {
    const rig = createRig();
    const rows = [];
    for (const q of RESTORE) rows.push(await seedTurn(rig, makeAnswer({ question: q })));
    rig.advance(1000);
    const odd = rows[1]?.turnId as string;
    const found = await knowledgeGapMiner.mine(
      await windowOf(rig),
      ctxOf(rig, { turnTainted: (id) => id === odd }),
    );
    expect(found[0]?.tainted).toBe(true);
  });

  it("facts hold topic terms and counts, never a whole question", async () => {
    const rig = createRig();
    for (const q of RESTORE) await seedTurn(rig, makeAnswer({ question: q }));
    rig.advance(1000);
    const [f] = await knowledgeGapMiner.mine(await windowOf(rig), ctxOf(rig));
    const text = JSON.stringify(f?.facts);
    for (const q of RESTORE) expect(text).not.toContain(q);
  });

  it("through the runner and Accept: a research item holds all the questions and sources", async () => {
    const rig = createRig();
    for (const q of RESTORE) await seedTurn(rig, makeAnswer({ question: q }));
    rig.advance(1000);
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "knowledge-gaps" }, ["knowledge-gaps"]);
    const inbox = createInboxService({
      store: rig.store,
      clock: rig.clock,
      hypervisorLabel: "Test hypervisor",
      backups: { state: () => backupState([]), refreshNow: async () => undefined },
      inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }) },
      kinds: [retrospectiveWeekly, researchOpen],
    });
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [knowledgeGapMiner],
      config,
    });
    const service = createRetroService({
      store: rig.store,
      clock: rig.clock,
      runner,
      audit: rig.audit,
      inbox,
      evalDrafts: { create: async () => ({ id: "x" }) as never },
    });
    const out = await service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    expect(out.run.proposals).toHaveLength(1);
    expect(out.run.proposals[0]?.key).toMatch(/^knowledge-gaps:/);
    await service.accept(operator, out.run.id, "p1");
    const items = (await inbox.list()).groups.flatMap((g) => g.items);
    const research = items.find((i) => i.kind === "research.open");
    const facts = research?.evidence.map((e) => e.fact) ?? [];
    expect(facts.filter((f) => f.startsWith("Asked: "))).toHaveLength(3);
    expect(facts).toContain("Sources searched: docs");
  });
});
