// The context engine service (spec 082 D1): the registry of the external engines (Akashic when
// configured, each `source-mcp` entry), the observing decorator that records every call they
// answer, and the two reads behind GET /api/engines. Built-in sources (the history source, live
// state, backups, runtime, health, storage, alerts) are never registered: SPEC 17 Q12 gave them
// no row.
import type {
  EngineCapabilityRow,
  EngineDetail,
  EngineList,
  EngineSummary,
  EngineVersions,
} from "@infra-plane/contracts";
import { parseAnswerRecord } from "../../domain/answer.js";
import type { ContextSourcePort, SourceCapabilities } from "../../ports/context-source.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { observeSource } from "./observe.js";
import {
  createEngineCallLog,
  ENGINE_CALL_KEEP_MS,
  type EngineCallLog,
  type EngineCallRecord,
} from "./records.js";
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
}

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
      return observeSource(port, {
        clock,
        record: (call) => {
          void log.record(call);
        },
      });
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
      return {
        engine: summarise(engine, calls, citations, needs),
        capabilities: capabilityRows(engine.port.capabilities()),
        latency: { ...latencyOf(timed), searches: searches.length },
        runsOn: null,
      };
    },
    bindInbox(reader) {
      inbox = reader;
    },
  };
};
