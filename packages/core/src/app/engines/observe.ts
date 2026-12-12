// The observing decorator (spec 082 D2): wraps a context source so every `search`, `fetch` and
// `currentVersion` call is recorded as an engine call. It also holds the call to its deadline, so
// a call that passes it is recorded `timed-out` at that moment, not when (if ever) the engine
// answers. The wrapped port is otherwise unchanged.
import type {
  ContextSourcePort,
  CurrentVersion,
  SourceHit,
  SourceItem,
  SourceRef,
} from "../../ports/context-source.js";
import { PortError } from "../../ports/errors.js";
import { DeadlineMissed } from "../qa-query.js";
import type { EngineCallInput } from "./records.js";

export interface ObserveOptions {
  /** Where each call goes. Fire-and-forget: its failure never reaches the caller. */
  readonly record: (call: EngineCallInput) => void;
  readonly clock: () => Date;
}

const DEADLINE_WORDS = /deadline|timed out|timeout/i;

/** A short code for a failure: never the error's message, which an adapter may have worded freely. */
export const errorCode = (err: unknown): { timedOut: boolean; code: string } => {
  if (err instanceof DeadlineMissed) return { timedOut: true, code: "deadline" };
  if (err instanceof PortError) {
    if (DEADLINE_WORDS.test(err.message)) return { timedOut: true, code: "deadline" };
    return { timedOut: false, code: err.code.toLowerCase() };
  }
  return { timedOut: false, code: "error" };
};

const raceDeadline = <T>(call: Promise<T>, remainingMs: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineMissed()), Math.max(0, remainingMs));
    call.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });

export const observeSource = (port: ContextSourcePort, opts: ObserveOptions): ContextSourcePort => {
  const observed = async <T>(
    op: EngineCallInput["op"],
    deadline: Date,
    run: () => Promise<T>,
    judge: (result: T) => { failed: boolean; hits: number | null },
  ): Promise<T> => {
    const started = opts.clock();
    const done = (partial: Pick<EngineCallInput, "outcome" | "error" | "hits">) =>
      opts.record({
        engine: port.name,
        op,
        ms: Math.max(0, opts.clock().getTime() - started.getTime()),
        at: opts.clock(),
        ...partial,
      });
    let result: T;
    try {
      result = await raceDeadline(
        Promise.resolve().then(run),
        deadline.getTime() - started.getTime(),
      );
    } catch (err) {
      const { timedOut, code } = errorCode(err);
      done({ outcome: timedOut ? "timed-out" : "failed", error: code, hits: null });
      throw err;
    }
    const verdict = judge(result);
    done(
      verdict.failed
        ? { outcome: "failed", error: "unreachable", hits: null }
        : { outcome: "ok", error: null, hits: verdict.hits },
    );
    return result;
  };

  return {
    name: port.name,
    capabilities: () => port.capabilities(),
    search: (query: string, deadline: Date): Promise<SourceHit[]> =>
      observed(
        "search",
        deadline,
        () => port.search(query, deadline),
        (hits) => ({ failed: false, hits: hits.length }),
      ),
    fetch: (id: string, deadline: Date): Promise<SourceItem | null> =>
      observed(
        "fetch",
        deadline,
        () => port.fetch(id, deadline),
        () => ({ failed: false, hits: null }),
      ),
    currentVersion: (ref: SourceRef, deadline: Date): Promise<CurrentVersion> =>
      observed(
        "version",
        deadline,
        () => port.currentVersion(ref, deadline),
        (v) => ({ failed: !v.known && v.reason === "unreachable", hits: null }),
      ),
  };
};
