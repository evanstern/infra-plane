// Spec 084: the Retrieval read model. Seeded answer records across engines (one answer cites two),
// a fixed clock, and figures checked against counts made directly on the store; the tab calls no
// engine, so an engine whose port throws on every call still reads.
import type { EvalRunRecord, GoldenSet } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createEngineCallLog } from "../src/app/engines/records.js";
import { createContextEngineService } from "../src/app/engines/service.js";
import { storeFreshness } from "../src/app/qa-freshness.js";
import type { AnswerRecord, CitationCheck } from "../src/domain/answer.js";
import type { ContextSourcePort } from "../src/ports/context-source.js";
import { createMiniStore, type MiniStore } from "./support/mini-store.js";
import { createStubSource } from "./support/stub-source.js";

const NOW = new Date("2026-12-10T12:00:00Z");
const H = 3_600_000;
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

interface Cite {
  readonly source: string;
  readonly item: string;
  readonly version?: string;
  readonly title?: string;
}

let seq = 0;
const answer = (
  at: Date,
  over: {
    state?: AnswerRecord["state"];
    question?: string;
    routed?: string[];
    timedOut?: string[];
    failed?: string[];
    cites?: Cite[];
    freshness?: CitationCheck[];
  },
): AnswerRecord => {
  seq += 1;
  const cites = over.cites ?? [];
  return {
    id: `answer:a${seq}`,
    version: 1,
    createdAt: at,
    schema: 1,
    conversationId: `conversation:c${seq}`,
    turn: 1,
    actorKey: "operator:op-1",
    actor: { kind: "operator", subject: "op-1", issuer: "https://idp.test" },
    question: over.question ?? `Question number ${seq}?`,
    state: over.state ?? "answered",
    sources: {
      routed: over.routed ?? [],
      timedOut: over.timedOut ?? [],
      failed: over.failed ?? [],
    },
    handles: cites.map((c, i) => ({
      handle: `S${i + 1}`,
      source: c.source,
      itemId: c.item,
      ref: { locator: c.item, version: c.version ?? "v1", url: null },
      updatedAt: at.toISOString(),
      kind: "document" as const,
      title: c.title ?? c.item,
      chunkText: null,
      carried: false,
    })),
    sentences: cites.map((_, i) => ({
      index: i,
      text: `Claim ${i}.`,
      uncited: false,
      droppedMarkers: 0,
      citations: [
        {
          handle: `S${i + 1}`,
          level1: "pass" as const,
          level2: "pass" as const,
          level3: "supported" as const,
          level3Reason: null,
        },
      ],
      heading: false,
      provenance: null,
    })),
    retracted: false,
    abstainReason: null,
    level3: "finished",
    finishedAt: at.toISOString(),
    cutOff: false,
    budgetSkipped: [],
    ...(over.freshness ? { freshness: over.freshness } : {}),
  } as AnswerRecord;
};

const check = (
  handle: string,
  state: CitationCheck["state"],
  reason: CitationCheck["reason"],
  at: Date,
): CitationCheck => ({
  handle,
  state,
  reason,
  checkedAt: at.toISOString(),
});

const seedAnswers = (store: MiniStore): AnswerRecord[] => {
  const list: AnswerRecord[] = [
    // today: cites docs twice (two sentences), the newer version of the runbook is stale
    answer(ago(1 * H), {
      routed: ["docs", "notes"],
      cites: [
        { source: "docs", item: "runbook", version: "v3", title: "Backup runbook" },
        { source: "docs", item: "runbook", version: "v3", title: "Backup runbook" },
      ],
      freshness: [
        check("S1", "stale", null, ago(30 * 60_000)),
        check("S2", "stale", null, ago(30 * 60_000)),
      ],
    }),
    // one answer citing two engines; the notes item is gone
    answer(ago(48 * H), {
      routed: ["docs", "notes"],
      cites: [
        { source: "docs", item: "runbook", version: "v2", title: "Backup runbook" },
        { source: "notes", item: "n1", title: "Spare disk" },
      ],
      freshness: [
        check("S1", "fresh", null, ago(47 * H)),
        check("S2", "unknown", "gone", ago(46 * H)),
      ],
    }),
    answer(ago(72 * H), {
      routed: ["docs", "notes"],
      cites: [{ source: "docs", item: "network", title: "Network notes" }],
    }),
    // routed docs, answered from notes only: no hit
    answer(ago(5 * 24 * H), {
      routed: ["docs", "notes"],
      question: "x".repeat(200),
      cites: [{ source: "notes", item: "n1", title: "Spare disk" }],
    }),
    // routed docs and it failed
    answer(ago(4 * 24 * H), {
      routed: ["docs"],
      failed: ["docs"],
      question: "Why did it fail?",
    }),
    // abstained, docs timed out
    answer(ago(6 * 24 * H), {
      state: "abstained",
      routed: ["docs"],
      timedOut: ["docs"],
      question: "Slow one?",
    }),
    // outside the 7 days, inside the 14: only the chart counts it
    answer(ago(8 * 24 * H), {
      routed: ["docs"],
      cites: [{ source: "docs", item: "runbook", title: "Backup runbook" }],
    }),
    // outside the 14 days
    answer(ago(20 * 24 * H), {
      routed: ["docs"],
      cites: [{ source: "docs", item: "runbook", title: "Backup runbook" }],
    }),
    // docs not routed while it was unreachable (the calls below)
    answer(ago(24 * H), { routed: ["notes"], question: "While docs was down?" }),
    // a model that was down cites nothing and is not an answer
    answer(ago(2 * H), { state: "model-unavailable" }),
  ];
  for (const a of list) store.seed("answer", a);
  return list;
};

const seedCalls = async (store: MiniStore) => {
  const log = createEngineCallLog(store);
  const call = (ms: number, outcome: "ok" | "failed", at: Date) =>
    log.record({
      engine: "docs",
      op: "search",
      outcome,
      ms,
      at,
      error: outcome === "ok" ? null : "unreachable",
      hits: outcome === "ok" ? 1 : null,
    });
  await call(100, "ok", ago(50 * H));
  await call(200, "ok", ago(49 * H));
  await call(300, "ok", ago(48 * H));
  // three failures in a row before the unrouted answer: unreachable then
  await call(3000, "failed", ago(30 * H));
  await call(3000, "failed", ago(29 * H));
  await call(3000, "failed", ago(28 * H));
};

const setup = (opts: { docsPort?: ContextSourcePort } = {}) => {
  const store = createMiniStore();
  const docs = opts.docsPort ?? createStubSource({ name: "docs", items: [] });
  const notes = createStubSource({ name: "notes", personal: true, items: [] });
  const service = createContextEngineService({
    store,
    clock: () => NOW,
    engines: [
      { name: "docs", adapter: "akashic", port: docs },
      { name: "notes", adapter: "source-mcp", port: notes },
    ],
    searchDeadlineMs: 200,
  });
  return { store, service };
};

const inWindow = (a: AnswerRecord, days: number): boolean =>
  a.createdAt.getTime() >= NOW.getTime() - days * 24 * H && a.createdAt.getTime() <= NOW.getTime();

/** A count made directly on the store's answer records, with no help from the service. */
const direct = async (store: MiniStore, engine: string) => {
  const page = await store.query<AnswerRecord>("answer", {}, { limit: 100 });
  let answers = 0;
  let citing = 0;
  let citations = 0;
  let stale = 0;
  let gone = 0;
  let timeouts = 0;
  const byDay = new Map<string, number>();
  for (const a of page.items) {
    const day = a.createdAt.toISOString().slice(0, 10);
    let mine = 0;
    for (const s of a.sentences) {
      for (const c of s.citations) {
        const h = a.handles.find((x) => x.handle === c.handle);
        if (h?.source !== engine || a.state !== "answered") continue;
        mine += 1;
        if (inWindow(a, 7)) {
          const f = a.freshness?.find((x) => x.handle === c.handle);
          if (f?.state === "stale") stale += 1;
          if (f?.state === "unknown" && f.reason === "gone") gone += 1;
        }
      }
    }
    if (inWindow(a, 14)) byDay.set(day, (byDay.get(day) ?? 0) + mine);
    if (!inWindow(a, 7)) continue;
    if (a.state === "answered") {
      answers += 1;
      if (mine > 0) citing += 1;
    }
    citations += mine;
    if (a.sources.routed.includes(engine) && a.sources.timedOut.includes(engine)) timeouts += 1;
  }
  return { answers, citing, citations, stale, gone, timeouts, byDay };
};

describe("the Retrieval read model", () => {
  it("matches counts made directly on the store, across engines", async () => {
    const { store, service } = setup();
    seedAnswers(store);
    await seedCalls(store);
    for (const engine of ["docs", "notes"]) {
      const r = await service.retrieval(engine);
      const d = await direct(store, engine);
      expect(r?.stats).toMatchObject({
        answers: d.answers,
        answersCiting: d.citing,
        citations: d.citations,
        stale: d.stale,
        gone: d.gone,
        timeouts: d.timeouts,
      });
      expect(r?.perDay).toHaveLength(14);
      expect(r?.perDay.at(-1)?.day).toBe("2026-12-10");
      for (const day of r?.perDay ?? []) {
        expect(day.citations).toBe(d.byDay.get(day.day) ?? 0);
      }
    }
    // spot values, so the direct count is not the only witness
    const docs = await service.retrieval("docs");
    expect(docs?.stats).toMatchObject({
      answers: 6,
      answersCiting: 3,
      citations: 4,
      stale: 2,
      gone: 0,
      timeouts: 1,
    });
    expect(docs?.perDay.find((x) => x.day === "2026-12-02")?.citations).toBe(1);
    const notes = await service.retrieval("notes");
    expect(notes?.stats).toMatchObject({ citations: 2, answersCiting: 2, gone: 1, stale: 0 });
  });

  it("takes latency from the answered searches, as the Overview does", async () => {
    const { store, service } = setup();
    seedAnswers(store);
    await seedCalls(store);
    const r = await service.retrieval("docs");
    const detail = await service.get("docs");
    expect(r?.stats.latency).toEqual(detail?.latency);
    expect(r?.stats.latency).toEqual({ medianMs: 200, p95Ms: 300, searches: 6 });
  });

  it("lists the most cited documents with the newest version, check and answer", async () => {
    const { store, service } = setup();
    const list = seedAnswers(store);
    const r = await service.retrieval("docs");
    expect(r?.mostCited.map((d) => [d.itemId, d.citations])).toEqual([
      ["runbook", 3],
      ["network", 1],
    ]);
    const runbook = r?.mostCited[0];
    expect(runbook).toMatchObject({ title: "Backup runbook", version: "v3", check: "stale" });
    expect(runbook?.answerId).toBe(list[0]?.id);
    expect(runbook?.conversationId).toBe(list[0]?.conversationId);
    expect(r?.mostCited[1]?.check).toBeNull();
    const n = await service.retrieval("notes");
    expect(n?.mostCited[0]).toMatchObject({ itemId: "n1", citations: 2, check: "gone" });
    expect(r?.countingFrom).toBe(ago(47 * H).toISOString());
  });

  it("says where it did not help, with the reason, newest first", async () => {
    const { store, service } = setup();
    seedAnswers(store);
    await seedCalls(store);
    const r = await service.retrieval("docs");
    expect(r?.didNotHelp.map((m) => m.reason)).toEqual([
      "not-searched-unreachable",
      "failed",
      "no-hit",
      "not-in-time",
    ]);
    const noHit = r?.didNotHelp.find((m) => m.reason === "no-hit");
    expect(noHit?.question).toHaveLength(120);
    expect(r?.didNotHelp[0]?.question).toBe("While docs was down?");
    expect(r?.didNotHelp.every((m) => m.answerId.startsWith("answer:"))).toBe(true);
  });

  it("splits days on the deployment's time zone", async () => {
    const store = createMiniStore();
    const port = createStubSource({ name: "docs", items: [] });
    const service = createContextEngineService({
      store,
      clock: () => new Date("2026-12-10T01:00:00Z"),
      engines: [{ name: "docs", adapter: "akashic", port }],
      searchDeadlineMs: 200,
      timeZone: "America/New_York",
    });
    // 23:30 on the 9th in New York is 04:30 UTC on the 10th
    store.seed(
      "answer",
      answer(new Date("2026-12-10T00:30:00Z"), {
        routed: ["docs"],
        cites: [{ source: "docs", item: "runbook" }],
      }),
    );
    const r = await service.retrieval("docs");
    expect(r?.timeZone).toBe("America/New_York");
    expect(r?.perDay.at(-1)?.day).toBe("2026-12-09");
    expect(r?.perDay.at(-1)?.citations).toBe(1);
  });

  it("is null for an unknown engine", async () => {
    expect(await setup().service.retrieval("nope")).toBeNull();
  });

  it("reads for an unreachable engine and makes no call of it", async () => {
    const calls: string[] = [];
    const boom = (op: string) => () => {
      calls.push(op);
      throw new Error("the engine must not be called");
    };
    const real = createStubSource({ name: "docs", items: [] });
    const port: ContextSourcePort = {
      name: "docs",
      capabilities: () => real.capabilities(),
      search: boom("search"),
      fetch: boom("fetch"),
      currentVersion: boom("currentVersion"),
    } as ContextSourcePort;
    const { store, service } = setup({ docsPort: port });
    seedAnswers(store);
    await seedCalls(store);
    const r = await service.retrieval("docs");
    expect(r?.stats.citations).toBe(4);
    expect(r?.didNotHelp.length).toBeGreaterThan(0);
    expect(calls).toEqual([]);
  });
});

describe("the evaluation card", () => {
  const set: GoldenSet = {
    schema: 1,
    name: "site",
    cases: [
      {
        id: "a",
        question: "q",
        expect: "answer",
        mustCite: ["docs:runbook"],
        mustContain: [],
        mustNotContain: [],
        tags: [],
      },
      {
        id: "b",
        question: "q",
        expect: "answer",
        mustCite: ["docs:network"],
        mustContain: [],
        mustNotContain: [],
        tags: [],
      },
      {
        id: "c",
        question: "q",
        expect: "answer",
        mustCite: ["notes:n1"],
        mustContain: [],
        mustNotContain: [],
        tags: [],
      },
    ],
  };
  const score = (id: string, passed: boolean, supported: number, unsupported: number) => ({
    caseId: id,
    expect: "answer" as const,
    answerId: null,
    conversationId: null,
    outcome: "answered" as const,
    errorCode: null,
    abstentionCorrect: true,
    citations: {
      total: supported + unsupported,
      supported,
      unsupported,
      notVerified: 0,
      checking: 0,
      reasons: {},
    },
    mustCite: { required: 1, cited: 1, missing: [] },
    phrasesMissing: [],
    provenance: null,
    answerMs: 10,
    judgeMs: 10,
    passed,
    failures: [],
  });
  const run = {
    id: "eval-run:r1",
    version: 1,
    createdAt: ago(H),
    schema: 1,
    set: "site",
    actor: { kind: "operator", subject: "op-1", issuer: "https://idp.test" },
    state: "finished",
    startedAt: ago(2 * H).toISOString(),
    finishedAt: ago(H).toISOString(),
    caseCount: 3,
    cases: [score("a", true, 2, 0), score("b", false, 1, 1), score("c", true, 5, 0)],
    totals: null,
  } as unknown as EvalRunRecord;

  it("filters the latest run to the cases that expect the engine", async () => {
    const { service } = setup();
    service.bindEvals({
      goldenSets: () => [set],
      list: async () => ({ items: [run], nextCursor: null }),
    });
    const r = await service.retrieval("docs");
    expect(r?.evaluation).toEqual({
      expectedCases: 2,
      cases: 2,
      passed: 1,
      citationPrecision: 3 / 4,
      lastRunAt: ago(H).toISOString(),
      sets: ["site"],
    });
  });

  it("is empty when no case expects the engine, and when no eval is bound", async () => {
    const { service } = setup();
    expect((await service.retrieval("docs"))?.evaluation).toBeNull();
    service.bindEvals({
      goldenSets: () => [set],
      list: async () => ({ items: [], nextCursor: null }),
    });
    expect((await service.retrieval("notes"))?.evaluation).toMatchObject({
      expectedCases: 1,
      cases: 0,
      lastRunAt: null,
    });
    expect(await service.retrieval("other-engine-name")).toBeNull();
  });
});

describe("storing citation checks (D1)", () => {
  const entry = (
    handle: string,
    state: "fresh" | "stale" | "unknown",
    reason?: "gone" | "unreachable",
  ) => ({
    handle,
    source: "docs",
    state,
    cited: "v1",
    current: reason ? { known: false as const, reason } : { known: true as const, version: "v2" },
    versionBasis: "exact" as const,
  });

  it("keeps the newest conclusive result per handle and skips unchanged ones", async () => {
    const store = createMiniStore();
    const a = answer(ago(H), { routed: ["docs"], cites: [{ source: "docs", item: "runbook" }] });
    store.seed("answer", a);
    await storeFreshness(store, a.id, [entry("S1", "stale")], ago(30 * 60_000));
    let rec = await store.get<AnswerRecord>("answer", a.id);
    expect(rec?.freshness).toEqual([check("S1", "stale", null, ago(30 * 60_000))]);
    expect(rec?.version).toBe(2);
    // the engine goes down: the inconclusive result does not erase the stale one
    await storeFreshness(store, a.id, [entry("S1", "unknown", "unreachable")], ago(10 * 60_000));
    rec = await store.get<AnswerRecord>("answer", a.id);
    expect(rec?.freshness?.[0]?.state).toBe("stale");
    // an unchanged result writes nothing
    await storeFreshness(store, a.id, [entry("S1", "stale")], ago(5 * 60_000));
    expect((await store.get<AnswerRecord>("answer", a.id))?.version).toBe(2);
    // gone replaces stale
    await storeFreshness(store, a.id, [entry("S1", "unknown", "gone")], ago(60_000));
    expect((await store.get<AnswerRecord>("answer", a.id))?.freshness?.[0]).toMatchObject({
      state: "unknown",
      reason: "gone",
    });
  });

  it("does not write while the answer is still being judged", async () => {
    const store = createMiniStore();
    const a = {
      ...answer(ago(H), { routed: ["docs"], cites: [{ source: "docs", item: "x" }] }),
      level3: "running" as const,
    };
    store.seed("answer", a);
    await storeFreshness(store, a.id, [entry("S1", "stale")], NOW);
    expect((await store.get<AnswerRecord>("answer", a.id))?.freshness).toBeUndefined();
  });
});
