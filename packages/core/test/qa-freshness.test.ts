import { describe, expect, it } from "vitest";
import { answerFreshness } from "../src/app/qa-freshness.js";
import {
  ANSWER_SCHEMA_VERSION,
  type AnswerRecord,
  type HandleEntry,
} from "../src/domain/answer.js";
import type {
  ContextSourcePort,
  CurrentVersion,
  SourceCapabilities,
} from "../src/ports/context-source.js";
import { operator } from "./support/qa-harness.js";

interface Script {
  readonly name?: string;
  readonly caps?: Partial<SourceCapabilities>;
  readonly current?: (locator: string) => CurrentVersion | Promise<CurrentVersion>;
}
const source = (s: Script): ContextSourcePort & { calls: string[] } => {
  const calls: string[] = [];
  return {
    name: s.name ?? "docs",
    calls,
    capabilities: () => ({
      currentVersion: true,
      versionBasis: "exact",
      kind: "document",
      ...s.caps,
    }),
    search: async () => [],
    fetch: async () => null,
    async currentVersion(ref) {
      calls.push(ref.locator);
      return s.current ? s.current(ref.locator) : { known: true, version: ref.version };
    },
  };
};

const handle = (n: number, over: Partial<HandleEntry> = {}): HandleEntry => ({
  handle: `S${n}`,
  source: "docs",
  itemId: `i${n}`,
  ref: { locator: `loc${n}`, version: "v1", url: null },
  updatedAt: "2026-01-01T00:00:00.000Z",
  kind: "document",
  title: `t${n}`,
  chunkText: "text",
  carried: false,
  ...over,
});
const answer = (handles: HandleEntry[], cited = handles.map((h) => h.handle)): AnswerRecord => ({
  id: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000001",
  version: 2,
  createdAt: new Date(),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000001",
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "q",
  state: "answered",
  sources: { routed: ["docs"], timedOut: [], failed: [] },
  handles,
  sentences: [
    {
      index: 0,
      text: "x",
      uncited: false,
      droppedMarkers: 0,
      heading: false,
      provenance: null,
      citations: cited.map((c) => ({
        handle: c,
        level1: "pass" as const,
        level2: "n/a" as const,
        level3: "supported" as const,
        level3Reason: null,
      })),
    },
  ],
  cutOff: false,
  budgetSkipped: [],
  retracted: false,
  abstainReason: null,
  level3: "finished",
  finishedAt: null,
});
const opts = (sources: ContextSourcePort[], deadlineMs = 100) => ({
  sources,
  deadlineMs,
  clock: () => new Date(),
});

describe("answerFreshness", () => {
  it("same version is fresh", async () => {
    const [e] = await answerFreshness(opts([source({})]), answer([handle(1)]));
    expect(e).toMatchObject({
      handle: "S1",
      state: "fresh",
      cited: "v1",
      current: { known: true, version: "v1" },
      versionBasis: "exact",
    });
  });

  it("a different version is stale and names both", async () => {
    const src = source({ current: () => ({ known: true, version: "v2" }) });
    const [e] = await answerFreshness(opts([src]), answer([handle(1)]));
    expect(e).toMatchObject({
      state: "stale",
      cited: "v1",
      current: { known: true, version: "v2" },
    });
  });

  it("known: false is unknown, keeping the reason", async () => {
    const src = source({ current: () => ({ known: false, reason: "gone" }) });
    const [e] = await answerFreshness(opts([src]), answer([handle(1)]));
    expect(e).toMatchObject({ state: "unknown", current: { known: false, reason: "gone" } });
  });

  it("a source that cannot report versions is unknown without a call", async () => {
    const src = source({ caps: { currentVersion: false } });
    const [e] = await answerFreshness(opts([src]), answer([handle(1)]));
    expect(e).toMatchObject({ state: "unknown", current: { known: false, reason: "unsupported" } });
    expect(src.calls).toEqual([]);
  });

  it("a live item is as-of, with no call and no staleness", async () => {
    const src = source({
      name: "hv",
      caps: { kind: "live", versionBasis: "live" },
      current: () => ({ known: true, version: "later" }),
    });
    const h = handle(1, {
      source: "hv",
      kind: "live",
      ref: { locator: "l", version: "t0", url: null },
    });
    const [e] = await answerFreshness(opts([src]), answer([h]));
    expect(e).toMatchObject({ state: "as-of", cited: "t0", versionBasis: "live" });
    expect(src.calls).toEqual([]);
  });

  it("reports the as-indexed basis", async () => {
    const src = source({ caps: { versionBasis: "as-indexed" } });
    const [e] = await answerFreshness(opts([src]), answer([handle(1)]));
    expect(e?.versionBasis).toBe("as-indexed");
  });

  it("calls once per distinct reference and shares the result", async () => {
    const src = source({});
    const hs = [
      handle(1),
      handle(2, { ref: { locator: "loc1", version: "v1", url: null } }),
      handle(3),
    ];
    const out = await answerFreshness(opts([src]), answer(hs));
    expect(out.map((e) => e.handle)).toEqual(["S1", "S2", "S3"]);
    expect([...src.calls].sort()).toEqual(["loc1", "loc3"]);
  });

  it("covers only cited handles", async () => {
    const src = source({});
    const out = await answerFreshness(opts([src]), answer([handle(1), handle(2)], ["S2"]));
    expect(out.map((e) => e.handle)).toEqual(["S2"]);
    expect(src.calls).toEqual(["loc2"]);
  });

  it("asks in parallel: slow calls overlap", async () => {
    const wait = () =>
      new Promise<CurrentVersion>((r) => setTimeout(() => r({ known: true, version: "v1" }), 60));
    const src = source({ current: wait });
    const t = Date.now();
    await answerFreshness(opts([src], 500), answer([handle(1), handle(2), handle(3)]));
    expect(Date.now() - t).toBeLessThan(150);
  });

  it("a source past its deadline is unknown and does not hold the others", async () => {
    const slow = source({ name: "slow", current: () => new Promise(() => undefined) });
    const ok = source({});
    const out = await answerFreshness(
      opts([slow, ok], 50),
      answer([handle(1, { source: "slow" }), handle(2)]),
    );
    expect(out[0]).toMatchObject({
      state: "unknown",
      current: { known: false, reason: "unreachable" },
    });
    expect(out[1]?.state).toBe("fresh");
  });

  it("a source that throws, or is no longer configured, is unknown; it never throws", async () => {
    const bad = source({
      current: () => {
        throw new Error("boom");
      },
    });
    const out = await answerFreshness(
      opts([bad]),
      answer([handle(1), handle(2, { source: "removed" })]),
    );
    expect(out[0]).toMatchObject({ state: "unknown", current: { reason: "unreachable" } });
    expect(out[1]).toMatchObject({ state: "unknown", versionBasis: null });
  });
});

describe("freshness is stored for the Retrieval tab (spec 084 D1)", () => {
  it("keeps the newest check per handle on the answer record when a check runs", async () => {
    const { ask, makeQa, readAnswer } = await import("./support/qa-harness.js");
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. "] });
    const t = await ask(h, "when do backups run?");
    await t.level3;
    const id = t.claim.answer.id;
    expect((await readAnswer(h, id)).freshness).toBeUndefined();
    const entries = await h.qa.freshness(operator, id);
    expect(entries.length).toBeGreaterThan(0);
    const stored = (await readAnswer(h, id)).freshness ?? [];
    expect(stored.map((c) => [c.handle, c.state])).toEqual(entries.map((e) => [e.handle, e.state]));
  });
});
