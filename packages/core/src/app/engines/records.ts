// The `engine-call` records (spec 082 D2): one per call infra-plane makes of a context engine
// (a search, a fetch or a version check), by answers and citation checks. The store has no delete,
// so an engine's calls live in a ring of ENGINE_CALL_RING slots (call N over slot N % ring, by
// compare-and-set), as the image-update checks do; reads keep only the last 8 days. A record holds
// the engine's name, the call's outcome and timing and a short error code: never a URL, a token, a
// header or the text of an error message.
import type { EngineOp, EngineOutcome } from "@infra-plane/contracts";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

/** Slots per engine. A busy estate asks a few hundred questions a week, so this holds the window. */
export const ENGINE_CALL_RING = 500;
/** Reads keep calls this recent (spec 082 D2). */
export const ENGINE_CALL_KEEP_MS = 8 * 24 * 60 * 60 * 1000;

export interface EngineCallInput {
  readonly engine: string;
  readonly op: EngineOp;
  readonly outcome: EngineOutcome;
  readonly ms: number;
  readonly at: Date;
  /** A short code ("unreachable", "deadline", "invalid", "error"); null on `ok`. */
  readonly error: string | null;
  /** The number of hits of a search; null for other calls and failed searches. */
  readonly hits: number | null;
}

export interface EngineCallRecord extends StoredRecord {
  readonly seq: number;
  readonly engine: string;
  readonly op: EngineOp;
  readonly outcome: EngineOutcome;
  readonly ms: number;
  readonly at: string;
  readonly error: string | null;
  readonly hits: number | null;
}

export interface EngineCallLog {
  /** Writes one call. Never rejects: a store failure must not fail the call it observes. */
  record(call: EngineCallInput): Promise<void>;
  /** An engine's calls at or after `since`, newest first. */
  recent(engine: string, since: Date): Promise<EngineCallRecord[]>;
}

const PAGE = 250;

export const createEngineCallLog = (store: RecordStorePort): EngineCallLog => {
  const readAll = async (engine: string): Promise<EngineCallRecord[]> => {
    const out: EngineCallRecord[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.query<EngineCallRecord>(
        "engine-call",
        { where: { engine } },
        cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
      );
      out.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined && out.length < ENGINE_CALL_RING + PAGE);
    return out;
  };

  // Each engine's writes run one after the other, so the sequence number stays linear.
  const chains = new Map<string, Promise<unknown>>();
  const seqs = new Map<string, number>();

  const write = async (call: EngineCallInput): Promise<void> => {
    let seq = seqs.get(call.engine);
    if (seq === undefined) {
      const existing = await readAll(call.engine);
      seq = existing.reduce((max, r) => Math.max(max, r.seq), 0);
    }
    seq += 1;
    for (let attempt = 0; attempt < 3; attempt++) {
      const id = `engine-call:${encodeURIComponent(call.engine)}:${seq % ENGINE_CALL_RING}`;
      const current = await store.get<EngineCallRecord>("engine-call", id);
      const next: EngineCallRecord = {
        id,
        version: current ? current.version + 1 : 1,
        createdAt: call.at,
        seq,
        engine: call.engine,
        op: call.op,
        outcome: call.outcome,
        ms: Math.max(0, Math.round(call.ms)),
        at: call.at.toISOString(),
        error: call.error,
        hits: call.hits,
      };
      try {
        if (current) await store.compareAndSet("engine-call", id, current.version, next);
        else await store.put("engine-call", next);
        seqs.set(call.engine, seq);
        return;
      } catch (e) {
        if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) continue;
        throw e;
      }
    }
  };

  return {
    record(call) {
      const prev = chains.get(call.engine) ?? Promise.resolve();
      const run = prev.then(() => write(call)).catch(() => undefined);
      chains.set(call.engine, run);
      return run;
    },
    async recent(engine, since) {
      const all = await readAll(engine);
      return all
        .filter((r) => new Date(r.at).getTime() >= since.getTime())
        .sort((a, b) => b.at.localeCompare(a.at) || b.seq - a.seq);
    },
  };
};
