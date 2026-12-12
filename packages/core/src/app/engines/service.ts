// The context engine service (spec 082 D1): the registry of the external engines (Akashic when
// configured, each `source-mcp` entry), the observing decorator that records every call they
// answer, and the two reads behind GET /api/engines. Built-in sources (the history source, live
// state, backups, runtime, health, storage, alerts) are never registered: SPEC 17 Q12 gave them
// no row.
import type {
  EngineCapabilityRow,
  EngineDetail,
  EngineFetchResult,
  EngineHealth,
  EngineList,
  EngineRetrieval,
  EngineSearchResult,
  EngineSummary,
  EngineUnreachable,
  EngineVersions,
} from "@infra-plane/contracts";
import { type AnswerRecord, parseAnswerRecord } from "../../domain/answer.js";
import { CHUNK_SIZE } from "../../domain/chunk.js";
import type { ContextSourcePort, SourceCapabilities } from "../../ports/context-source.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { EvalService } from "../evals/service.js";
import { buildHealth, type EngineTransition, engineTransitions, streakOf } from "./health.js";
import { errorCode, observeSource } from "./observe.js";
import {
  createEngineCallLog,
  ENGINE_CALL_KEEP_MS,
  type EngineCallLog,
  type EngineCallRecord,
} from "./records.js";
import { buildRetrieval, retrievalSince } from "./retrieval.js";
import {
  DEFAULT_ENGINE_STATE_RULES,
  deriveEngineState,
  type EngineStateRules,
  latencyOf,
} from "./state.js";

/** One external engine as the wiring knows it. */
export interface EngineRegistration {
  /** The configured name; also the source's `name`. */
  readonly name: string;
  /** The adapter's name; an open string so a later adapter adds a value, not a code path. */
  readonly adapter: string;
  readonly port: ContextSourcePort;
  /** The engine's own search deadline; the service default when absent. */
  readonly deadlineMs?: number;
}

export interface EngineServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly engines: readonly EngineRegistration[];
  /** The search deadline of an engine that has no own (the Q&A source deadline). */
  readonly searchDeadlineMs: number;
  readonly rules?: EngineStateRules;
  /** The deployment's IANA zone (IP_TIMEZONE): the days of the Retrieval chart. Default UTC. */
  readonly timeZone?: string;
}

/** What the Retrieval tab reads of the answer-quality evals (spec 084 D6). */
export type EngineEvalReader = Pick<EvalService, "goldenSets" | "list">;

/** What the engine's Inbox items are read from; bound once the Inbox exists (spec 082 D7). */
export type EngineInboxReader = () => Promise<readonly { entity: { kind: string; id: string } }[]>;

export interface ContextEngineService {
  /** The registered engines' names, in configuration order. */
  names(): readonly string[];
  /** The port Q&A should call: the observed one for a registered engine, the port itself otherwise. */
  observe(port: ContextSourcePort): ContextSourcePort;
  list(): Promise<EngineList>;
  /** Null when no engine has the name. */
  get(name: string): Promise<EngineDetail | null>;
  bindInbox(reader: EngineInboxReader): void;
  /** The Health tab (spec 085 D5), from the engine-call records only. Null for an unknown name. */
  health(name: string, now?: Date): Promise<EngineHealth | null>;
  /** Every engine whose state is `unreachable`, with its streak facts (the Inbox kind reads this). */
  unreachable(): Promise<readonly (EngineUnreachable & { readonly name: string })[]>;
  /** State changes of every engine (or one), derived from the recorded searches (spec 085 D6). */
  stateChanges(name?: string): Promise<EngineTransition[]>;
  /** Binds the evals the Retrieval tab's Evaluation card reads; without them it reads as none. */
  bindEvals(evals: EngineEvalReader): void;
  /**
   * The Retrieval tab (spec 084 D2): how answers used the engine, counted from the answer records
   * of the last 14 days and the engine-call records. It calls no engine, so it reads the same for
   * an engine that is unreachable. Null when no engine has the name.
   */
  retrieval(name: string, now?: Date): Promise<EngineRetrieval | null>;
  /**
   * Try a search (spec 083 D1): one query against one engine, once, under the engine's own
   * deadline. No routing, no fusion, no other engine. Null when no engine has the name. A failure
   * or a timeout is an outcome in the result; it never throws.
   */
  trySearch(name: string, query: string): Promise<EngineSearchResult | null>;
  /** Fetch one item of one engine (spec 083 D3), the content cut to an answer chunk. */
  tryFetch(name: string, id: string): Promise<EngineFetchResult | null>;
}

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const versionsOf = (caps: SourceCapabilities): EngineVersions =>
  !caps.currentVersion ? "unknown" : caps.versionBasis === "as-indexed" ? "as-indexed" : "exact";

/** The capabilities table's rows: one per built capability, each from `capabilities()` (D11). */
export const capabilityRows = (caps: SourceCapabilities): EngineCapabilityRow[] => {
  const versions: EngineCapabilityRow = !caps.currentVersion
    ? {
        id: "versions",
        state: "not-reported",
        sentence:
          "This engine cannot say whether a source it returned has changed, so citations to it show no freshness check.",
      }
    : caps.versionBasis === "as-indexed"
      ? {
          id: "versions",
          state: "in-part",
          sentence:
            "This engine reports a version, but it lags the engine's own indexing, so a citation can be one index run behind.",
        }
      : {
          id: "versions",
          state: "reported",
          sentence:
            "This engine reports the exact current version of a source, so staleness is checked.",
        };
  return [
    {
      id: "search",
      state: "reported",
      sentence: "Every question is searched here, and the ranked hits are read.",
    },
    {
      id: "fetch",
      state: "reported",
      sentence:
        "A hit is fetched in full before it is quoted, so a citation carries the engine's own text.",
    },
    versions,
  ];
};

interface CitationTally {
  count: number;
  answersCiting: number;
}

export const createContextEngineService = (opts: EngineServiceOptions): ContextEngineService => {
  const { store, clock } = opts;
  const rules = opts.rules ?? DEFAULT_ENGINE_STATE_RULES;
  const log: EngineCallLog = createEngineCallLog(store);
  const byName = new Map(opts.engines.map((e) => [e.name, e]));
  let inbox: EngineInboxReader | null = null;
  let evals: EngineEvalReader | null = null;
  const timeZone = opts.timeZone ?? "UTC";
  // The observed port of each engine, so a tried call is an ordinary recorded engine call.
  const observed = new Map<string, ContextSourcePort>();
  const observedPort = (engine: EngineRegistration): ContextSourcePort => {
    let port = observed.get(engine.name);
    if (!port) {
      port = observeSource(engine.port, {
        clock,
        record: (call) => {
          void log.record(call);
        },
      });
      observed.set(engine.name, port);
    }
    return port;
  };

  const deadlineOf = (e: EngineRegistration): number => e.deadlineMs ?? opts.searchDeadlineMs;

  /** Per engine: the citations of the last 7 days and the number of answers in the window. */
  const tallyCitations = async (): Promise<{
    perEngine: Map<string, CitationTally>;
    answers: number;
  }> => {
    const perEngine = new Map<string, CitationTally>();
    let answers = 0;
    const from = new Date(clock().getTime() - WINDOW_MS);
    let cursor: string | undefined;
    do {
      const page = await store.query(
        "answer",
        { from },
        cursor === undefined ? { limit: 200 } : { limit: 200, cursor },
      );
      for (const raw of page.items) {
        let answer: ReturnType<typeof parseAnswerRecord>;
        try {
          answer = parseAnswerRecord(raw);
        } catch {
          continue;
        }
        if (answer.state !== "answered") continue;
        answers += 1;
        const sourceOf = new Map(answer.handles.map((h) => [h.handle, h.source]));
        const citing = new Set<string>();
        for (const sentence of answer.sentences) {
          for (const c of sentence.citations) {
            const source = sourceOf.get(c.handle);
            if (source === undefined || !byName.has(source)) continue;
            const t = perEngine.get(source) ?? { count: 0, answersCiting: 0 };
            t.count += 1;
            perEngine.set(source, t);
            citing.add(source);
          }
        }
        for (const source of citing) {
          const t = perEngine.get(source);
          if (t) t.answersCiting += 1;
        }
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return { perEngine, answers };
  };

  const needsYouOf = async (): Promise<Map<string, number>> => {
    const counts = new Map<string, number>();
    if (!inbox) return counts;
    try {
      for (const item of await inbox()) {
        if (item.entity.kind !== "engine") continue;
        counts.set(item.entity.id, (counts.get(item.entity.id) ?? 0) + 1);
      }
    } catch {
      // An unread Inbox shows "nothing", never a guess.
    }
    return counts;
  };

  const summarise = (
    engine: EngineRegistration,
    calls: readonly EngineCallRecord[],
    citations: { perEngine: Map<string, CitationTally>; answers: number },
    needs: Map<string, number>,
  ): EngineSummary => {
    const caps = engine.port.capabilities();
    const searches = calls.filter((c) => c.op === "search");
    const last = searches[0];
    return {
      name: engine.name,
      adapter: engine.adapter,
      personal: caps.personal === true,
      kind: caps.kind,
      state: deriveEngineState(searches, deadlineOf(engine), rules),
      lastSearch: last ? { outcome: last.outcome, at: last.at, ms: last.ms } : null,
      versions: versionsOf(caps),
      citations: {
        count: citations.perEngine.get(engine.name)?.count ?? 0,
        answersCiting: citations.perEngine.get(engine.name)?.answersCiting ?? 0,
        answers: citations.answers,
      },
      needsYou: needs.get(engine.name) ?? 0,
    };
  };

  const callsOf = (engine: EngineRegistration): Promise<EngineCallRecord[]> =>
    log.recent(engine.name, new Date(clock().getTime() - ENGINE_CALL_KEEP_MS)).catch(() => []);

  return {
    names: () => opts.engines.map((e) => e.name),
    observe(port) {
      const engine = byName.get(port.name);
      if (!engine || engine.port !== port) return port;
      return observedPort(engine);
    },
    async list() {
      const [citations, needs] = await Promise.all([
        tallyCitations().catch(() => ({ perEngine: new Map<string, CitationTally>(), answers: 0 })),
        needsYouOf(),
      ]);
      const engines = await Promise.all(
        opts.engines.map(async (e) => summarise(e, await callsOf(e), citations, needs)),
      );
      return { engines, adapters: new Set(engines.map((e) => e.adapter)).size };
    },
    async get(name) {
      const engine = byName.get(name);
      if (!engine) return null;
      const [calls, citations, needs] = await Promise.all([
        callsOf(engine),
        tallyCitations().catch(() => ({ perEngine: new Map<string, CitationTally>(), answers: 0 })),
        needsYouOf(),
      ]);
      const windowStart = clock().getTime() - WINDOW_MS;
      const searches = calls.filter(
        (c) => c.op === "search" && new Date(c.at).getTime() >= windowStart,
      );
      const timed = searches.filter((c) => c.outcome === "ok").map((c) => c.ms);
      const summary = summarise(engine, calls, citations, needs);
      return {
        engine: summary,
        capabilities: capabilityRows(engine.port.capabilities()),
        latency: { ...latencyOf(timed), searches: searches.length },
        lastAnsweredAt: calls.find((c) => c.op === "search" && c.outcome === "ok")?.at ?? null,
        runsOn: null,
        unreachable: summary.state === "unreachable" ? streakOf(calls, rules) : null,
      };
    },
    async health(name, at) {
      const engine = byName.get(name);
      if (!engine) return null;
      return buildHealth({
        engine: name,
        calls: await callsOf(engine),
        now: at ?? clock(),
        deadlineMs: deadlineOf(engine),
        rules,
        currentVersion: engine.port.capabilities().currentVersion,
      });
    },
    async unreachable() {
      const out: (EngineUnreachable & { name: string })[] = [];
      for (const e of opts.engines) {
        const calls = await callsOf(e);
        const searches = calls.filter((c) => c.op === "search");
        if (deriveEngineState(searches, deadlineOf(e), rules) !== "unreachable") continue;
        const facts = streakOf(calls, rules);
        if (facts) out.push({ name: e.name, ...facts });
      }
      return out;
    },
    async stateChanges(name) {
      const out: EngineTransition[] = [];
      for (const e of opts.engines) {
        if (name !== undefined && e.name !== name) continue;
        out.push(...engineTransitions(e.name, await callsOf(e), deadlineOf(e), rules));
      }
      return out;
    },
    bindInbox(reader) {
      inbox = reader;
    },
    bindEvals(reader) {
      evals = reader;
    },
    async retrieval(name, at) {
      const engine = byName.get(name);
      if (!engine) return null;
      const now = at ?? clock();
      const from = retrievalSince(now, timeZone);
      const answers: AnswerRecord[] = [];
      let cursor: string | undefined;
      do {
        const page = await store.query(
          "answer",
          { from },
          cursor === undefined ? { limit: 200 } : { limit: 200, cursor },
        );
        for (const raw of page.items) {
          try {
            answers.push(parseAnswerRecord(raw));
          } catch {
            // A record that fails its schema is not counted.
          }
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      // Only the records are read: no call is made of the engine itself.
      const calls = await callsOf(engine);
      const reader = evals;
      return buildRetrieval({
        engine: name,
        deadlineMs: deadlineOf(engine),
        rules,
        now,
        timeZone,
        answers,
        calls,
        evals: reader
          ? {
              sets: reader.goldenSets(),
              latestRun: async (set) => {
                try {
                  const page = await reader.list({ limit: 50 }, { set });
                  return page.items.find((r) => r.state === "finished") ?? null;
                } catch {
                  return null;
                }
              },
            }
          : null,
      });
    },
    async trySearch(name, query) {
      const engine = byName.get(name);
      if (!engine) return null;
      const started = clock().getTime();
      const deadline = new Date(started + deadlineOf(engine));
      try {
        const found = await observedPort(engine).search(query, deadline);
        return {
          hits: found.map((h, i) => ({
            rank: h.rank >= 1 ? h.rank : i + 1,
            id: h.id,
            title: h.title,
            snippet: h.snippet,
          })),
          ms: Math.max(0, clock().getTime() - started),
          outcome: "ok",
          error: null,
        };
      } catch (err) {
        const { timedOut, code } = errorCode(err);
        return {
          hits: [],
          ms: Math.max(0, clock().getTime() - started),
          outcome: timedOut ? "timed-out" : "failed",
          error: code,
        };
      }
    },
    async tryFetch(name, id) {
      const engine = byName.get(name);
      if (!engine) return null;
      const started = clock().getTime();
      const deadline = new Date(started + deadlineOf(engine));
      try {
        const item = await observedPort(engine).fetch(id, deadline);
        const ms = Math.max(0, clock().getTime() - started);
        if (!item) return { item: null, ms, outcome: "ok", error: null };
        return {
          item: {
            id: item.id,
            title: item.title,
            version: item.ref.version,
            updatedAt: item.updatedAt.toISOString(),
            url: item.ref.url,
            content: item.content.slice(0, CHUNK_SIZE),
            truncated: item.content.length > CHUNK_SIZE,
          },
          ms,
          outcome: "ok",
          error: null,
        };
      } catch (err) {
        const { timedOut, code } = errorCode(err);
        return {
          item: null,
          ms: Math.max(0, clock().getTime() - started),
          outcome: timedOut ? "timed-out" : "failed",
          error: code,
        };
      }
    },
  };
};
