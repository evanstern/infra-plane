// Reading a workload's logs (spec 044, research R5, FR-009). The adapter returns raw lines; this
// is where they are redacted, cut at 4 KB and searched, so every surface (HTTP, MCP, Q&A) serves
// the same bytes. A search is a substring filter over at most the last 5,000 lines.

import { GateError } from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type { RuntimeLogLine, WorkloadRuntimePort } from "../ports/workload-runtime.js";
import type { RuntimeInventoryService } from "./runtime-inventory.js";

/** Lines a read returns when the caller names no `tail`. */
export const DEFAULT_LOG_TAIL = 200;
/** Most lines one read returns or one search scans. */
export const MAX_LOG_LINES = 5000;
/** Longest line served; the rest is cut. */
export const MAX_LOG_LINE_CHARS = 4096;
const CUT_MARKER = " … [line cut]";

export interface RuntimeLogQuery {
  readonly tail?: number;
  readonly since?: Date;
  /** Case-insensitive substring; applied over the last 5,000 lines. */
  readonly q?: string;
}

export interface RuntimeLogPage {
  readonly lines: readonly RuntimeLogLine[];
  /** True when older lines than the ones scanned may exist. */
  readonly truncated: boolean;
  /** How many lines were examined (the search window). */
  readonly searchedLines: number;
}

export interface RuntimeLogs {
  read(host: string, workloadId: string, query: RuntimeLogQuery): Promise<RuntimeLogPage>;
  /** Ends when `signal` aborts. Throws a GateError at once when the host cannot follow. */
  follow(
    host: string,
    workloadId: string,
    opts: { since?: Date; signal: AbortSignal },
  ): AsyncIterable<RuntimeLogLine>;
}

/** One line of text as every surface serves it: secrets redacted, then cut at 4 KB. */
export const redactAndCutLine = (raw: string): string => {
  const text = redactSecrets(raw);
  return text.length > MAX_LOG_LINE_CHARS ? text.slice(0, MAX_LOG_LINE_CHARS) + CUT_MARKER : text;
};

const clean = (l: RuntimeLogLine): RuntimeLogLine => ({ ...l, text: redactAndCutLine(l.text) });

/** A port failure as the registry refusal every surface reports. */
export const runtimeRefusal = (err: unknown): unknown => {
  if (!isPortError(err)) return err;
  switch (err.code) {
    case "NotFound":
      return new GateError(
        "runtime.workload_not_found",
        "That workload was not found on the host.",
      );
    case "Unsupported":
    case "Forbidden":
      return new GateError("runtime.unsupported", "This runtime host does not offer that.");
    case "Unreachable":
      return new GateError("runtime.unreachable", "The runtime host could not be reached.");
    default:
      return err;
  }
};

export const createRuntimeLogs = (inventory: RuntimeInventoryService): RuntimeLogs => {
  const portOf = (host: string): WorkloadRuntimePort => {
    const entry = inventory.runtimes().get(host);
    if (!entry)
      throw new GateError("runtime.host_not_found", `Runtime host "${host}" is not configured.`);
    return entry.port;
  };

  return {
    async read(host, workloadId, query) {
      const port = portOf(host);
      if (!port.capabilities().logs) {
        throw new GateError("runtime.unsupported", `Runtime host "${host}" does not offer logs.`);
      }
      const tail = Math.min(query.tail ?? DEFAULT_LOG_TAIL, MAX_LOG_LINES);
      const window = query.q === undefined ? tail : MAX_LOG_LINES;
      let raw: RuntimeLogLine[];
      try {
        raw = await port.logs(workloadId, {
          tail: window,
          ...(query.since ? { since: query.since } : {}),
        });
      } catch (err) {
        throw runtimeRefusal(err);
      }
      const lines = raw.map(clean);
      const truncated = raw.length >= window;
      if (query.q === undefined) return { lines, truncated, searchedLines: lines.length };
      const needle = query.q.toLowerCase();
      const hits = lines.filter((l) => l.text.toLowerCase().includes(needle));
      return { lines: hits.slice(-tail), truncated, searchedLines: lines.length };
    },

    follow(host, workloadId, opts) {
      const port = portOf(host);
      if (!port.capabilities().logsFollow) {
        throw new GateError("runtime.unsupported", `Runtime host "${host}" cannot follow logs.`);
      }
      return (async function* () {
        try {
          for await (const l of port.followLogs(workloadId, opts)) yield clean(l);
        } catch (err) {
          if (opts.signal.aborted) return;
          throw runtimeRefusal(err);
        }
      })();
    },
  };
};
