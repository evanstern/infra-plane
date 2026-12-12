// The log service (spec 061, FR-004): the app's one door to the log-query port. It places entity
// keys on grouped label selectors and lines on entities, resolves the window, applies the limits,
// redacts and cuts every line (the same bytes runtime-logs serves), fills gaps in counts, and turns
// port errors into the `logs.*` registry codes, naming the store when it cannot be reached.
// Read-only (ADR-0033): nothing here writes to the store.
import type {
  LogCountInput,
  LogCounts,
  LogDraftInput,
  LogNativeInput,
  LogQueryInput,
  LogQueryPage,
  LogStoreView,
  LogWindow,
  NewSinceQuery,
  PatternReport,
  QueryDraft,
  StoreLogLineView,
} from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { isPortError } from "../../ports/errors.js";
import type { LlmProviderPort } from "../../ports/llm-provider.js";
import type {
  LogLinesResult,
  LogQuery,
  LogQueryPort,
  StoreLogLine,
} from "../../ports/log-query.js";
import { redactAndCutLine } from "../runtime-logs.js";
import { draftQuery } from "./draft.js";
import {
  DEFAULT_LOG_LABELS,
  entityOfLine,
  type LogLabels,
  type LogWorld,
  placeEntities,
} from "./mapping.js";
import { computePatterns } from "./patterns.js";

export const DEFAULT_UI_LINES = 500;
export const DEFAULT_API_LINES = 5000;
export const DEFAULT_PATTERN_SCAN = 20_000;
/** Most buckets one count answers. */
export const MAX_COUNT_POINTS = 10_000;

/** Which surface asks: the UI is capped lower than the API and operations. */
export type LogSurface = "ui" | "api";

export interface LogLimits {
  readonly uiLines: number;
  readonly apiLines: number;
  readonly patternScan: number;
}

export interface LogServiceOptions {
  readonly store: LogQueryPort;
  /** The world as it is now; read once per call. */
  readonly world: () => Promise<LogWorld>;
  readonly clock: () => Date;
  readonly labels?: Partial<LogLabels>;
  readonly limits?: Partial<LogLimits>;
  /** Time one store call may take. Default 10 000 ms. */
  readonly timeoutMs?: number;
  /** The model that drafts queries from questions; without one, `draft` says it is unavailable. */
  readonly llm?: LlmProviderPort;
  /** The operator's IANA zone (IP_TIMEZONE), told to the drafter. Default UTC. */
  readonly timezone?: string;
}

export interface LogService {
  query(input: LogQueryInput, surface?: LogSurface): Promise<LogQueryPage>;
  native(input: LogNativeInput, surface?: LogSurface): Promise<LogQueryPage>;
  count(input: LogCountInput): Promise<LogCounts>;
  /** Patterns new in the last `hours` (default 24) against the `hours` before, or rising 10x. */
  newSince(input: NewSinceQuery): Promise<PatternReport>;
  /** True when a model is configured to draft queries. */
  readonly draftAvailable: boolean;
  /** A draft of a query from a question; never calls the store. */
  draft(input: LogDraftInput): Promise<QueryDraft>;
  /** The store as Settings shows it. */
  view(): LogStoreView;
}

const WINDOW_MS: Record<LogWindow, number> = {
  "15m": 15 * 60_000,
  "1h": 3_600_000,
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
};
const DEFAULT_WINDOW: LogWindow = "1h";

const badQuery = (why: string): GateError => new GateError("logs.bad_query", why);

/** The sentence of a port failure; the adapter already redacted the store's text. */
const refusalOf = (err: unknown, store: string, native: boolean): unknown => {
  if (!isPortError(err)) return err;
  const said = redactSecrets(err.message).slice(0, 300);
  switch (err.code) {
    case "Unreachable":
      return new GateError("unreachable", `The log store "${store}" could not be reached.`);
    case "Forbidden":
      return new GateError(
        "logs.store_refused",
        `The log store "${store}" refused the credential.`,
      );
    case "Unsupported":
      return new GateError(
        "logs.no_native",
        `The log store "${store}" does not run native queries.`,
      );
    case "Invalid":
      return native
        ? new GateError("logs.store_refused", said)
        : new GateError("logs.bad_query", said);
    default:
      return new GateError("logs.store_refused", `The log store "${store}" failed the read.`);
  }
};

export interface ResolvedWindow {
  readonly from: Date;
  readonly to: Date;
}

export const resolveWindow = (
  clock: () => Date,
  input: { from?: string | undefined; to?: string | undefined; window?: LogWindow | undefined },
): ResolvedWindow => {
  const to = input.to === undefined ? clock() : new Date(input.to);
  const from =
    input.from === undefined
      ? new Date(to.getTime() - WINDOW_MS[input.window ?? DEFAULT_WINDOW])
      : new Date(input.from);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
    throw badQuery("The time window is not a valid time.");
  if (from.getTime() >= to.getTime()) throw badQuery("The window must start before it ends.");
  return { from, to };
};

export const createLogService = (opts: LogServiceOptions): LogService => {
  const store = opts.store;
  const labels: LogLabels = { ...DEFAULT_LOG_LABELS, ...opts.labels };
  const limits: LogLimits = {
    uiLines: opts.limits?.uiLines ?? DEFAULT_UI_LINES,
    apiLines: opts.limits?.apiLines ?? DEFAULT_API_LINES,
    patternScan: opts.limits?.patternScan ?? DEFAULT_PATTERN_SCAN,
  };
  const timeoutMs = opts.timeoutMs ?? 10_000;
  let lastRead: Date | null = null;
  let failure: string | null = null;

  const deadline = (): Date => new Date(opts.clock().getTime() + timeoutMs);

  /** Runs one store call; records the outcome for the Settings row. */
  const guarded = async <T>(native: boolean, fn: () => Promise<T>): Promise<T> => {
    try {
      const r = await fn();
      lastRead = opts.clock();
      failure = null;
      return r;
    } catch (err) {
      const refusal = refusalOf(err, store.name, native);
      if (refusal instanceof GateError) failure = refusal.message;
      throw refusal;
    }
  };

  const toQuery = (input: LogQueryInput, world: LogWorld, surface: LogSurface): LogQuery => {
    const { from, to } = resolveWindow(opts.clock, input);
    const placed = placeEntities(world, labels, input.entities ?? []);
    if (placed.unplaced.length > 0)
      throw new GateError(
        "logs.unplaced_entity",
        `Cannot place on the log store: ${placed.unplaced.join(", ")}.`,
        { unplaced: placed.unplaced },
      );
    const cap = surface === "ui" ? limits.uiLines : limits.apiLines;
    return {
      selectors: placed.groups,
      terms: input.terms ?? [],
      excludeTerms: input.exclude ?? [],
      level: input.level ?? null,
      from,
      to,
      limit: Math.min(input.limit ?? cap, cap),
    };
  };

  const compiled = (q: LogQuery) => {
    try {
      return { language: store.capabilities().language, text: store.compile(q) };
    } catch (err) {
      throw refusalOf(err, store.name, false);
    }
  };

  const cleanLines = (lines: readonly StoreLogLine[], world: LogWorld): StoreLogLineView[] =>
    lines.map((l) => ({
      at: l.at.toISOString(),
      entity: entityOfLine(world, labels, l.labels),
      labels: Object.fromEntries(Object.entries(l.labels).map(([k, v]) => [k, redactSecrets(v)])),
      level: l.level,
      text: redactAndCutLine(l.text),
    }));

  const pageOf = (
    r: LogLinesResult,
    world: LogWorld,
    native: { language: string | null; text: string } | null,
  ): LogQueryPage => ({
    lines: cleanLines(r.lines, world),
    more: r.more,
    native,
    readAt: opts.clock().toISOString(),
    retentionDays: store.capabilities().retentionDays,
  });

  /**
   * Reads a window newest first, a page at a time, up to `max` lines (a store may cap one answer
   * below the scan limit). `sampled`: lines older than the ones returned exist. A line that shares
   * the millisecond of a page's oldest line may be skipped at the boundary.
   */
  const scan = async (
    base: LogQuery,
    max: number,
  ): Promise<{ lines: StoreLogLine[]; sampled: boolean }> => {
    const lines: StoreLogLine[] = [];
    let to = base.to;
    let more = false;
    while (lines.length < max) {
      const r = await guarded(false, () =>
        store.query(
          { ...base, to, limit: Math.min(limits.apiLines, max - lines.length) },
          deadline(),
        ),
      );
      lines.push(...r.lines);
      more = r.more;
      const oldest = r.lines.at(-1);
      if (!r.more || !oldest) {
        more = false;
        break;
      }
      to = new Date(oldest.at.getTime() - 1);
      if (to.getTime() <= base.from.getTime()) {
        more = false;
        break;
      }
    }
    return { lines, sampled: more && lines.length >= max };
  };

  return {
    draftAvailable: opts.llm !== undefined,

    async draft(input) {
      if (!opts.llm)
        throw new GateError("logs.draft_failed", "The language model is not configured.");
      const world = await opts.world();
      return draftQuery(
        {
          llm: opts.llm,
          world,
          labels,
          now: opts.clock(),
          timezone: opts.timezone ?? "UTC",
          timeoutMs,
        },
        input.question,
      );
    },

    async newSince(input) {
      const hours = input.hours ?? 24;
      const world = await opts.world();
      const now = opts.clock();
      const span = hours * 3_600_000;
      const split = new Date(now.getTime() - span);
      const placed = placeEntities(world, labels, input.entity ? [input.entity] : []);
      if (placed.unplaced.length > 0)
        throw new GateError(
          "logs.unplaced_entity",
          `Cannot place on the log store: ${placed.unplaced.join(", ")}.`,
          { unplaced: placed.unplaced },
        );
      const q = (from: Date, to: Date): LogQuery => ({
        selectors: placed.groups,
        terms: [],
        excludeTerms: [],
        level: null,
        from,
        to,
        limit: limits.apiLines,
      });
      const current = await scan(q(split, now), limits.patternScan);
      const previous = await scan(q(new Date(split.getTime() - span), split), limits.patternScan);
      return {
        patterns: computePatterns(current.lines, previous.lines, (l) =>
          entityOfLine(world, labels, l.labels),
        ),
        scanned: current.lines.length,
        sampled: current.sampled || previous.sampled,
        hours,
        readAt: now.toISOString(),
      };
    },

    async query(input, surface = "api") {
      const world = await opts.world();
      const q = toQuery(input, world, surface);
      const native = compiled(q);
      const r = await guarded(false, () => store.query(q, deadline()));
      return pageOf(r, world, native);
    },

    async native(input, surface = "api") {
      const caps = store.capabilities();
      if (!caps.nativeQuery)
        throw new GateError(
          "logs.no_native",
          `The log store "${store.name}" does not run native queries.`,
        );
      const from = new Date(input.from);
      const to = new Date(input.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to)
        throw badQuery("The window must start before it ends.");
      const cap = surface === "ui" ? limits.uiLines : limits.apiLines;
      const world = await opts.world();
      const r = await guarded(true, () =>
        store.queryNative(input.text, from, to, Math.min(input.limit, cap), deadline()),
      );
      return pageOf(r, world, { language: caps.language, text: input.text });
    },

    async count(input) {
      const world = await opts.world();
      const q = toQuery(input, world, "api");
      const stepMs = input.stepSec * 1000;
      const first = Math.floor(q.from.getTime() / stepMs) * stepMs;
      const last = Math.floor(q.to.getTime() / stepMs) * stepMs;
      if ((last - first) / stepMs + 1 > MAX_COUNT_POINTS)
        throw new GateError("bad-input", "That step makes too many points; use a longer step.");
      const native = compiled(q);
      const raw = await guarded(false, () => store.countOverTime(q, input.stepSec, deadline()));
      const sums = new Map<number, number>();
      for (const b of raw) {
        const k = Math.floor(b.at.getTime() / stepMs) * stepMs;
        sums.set(k, (sums.get(k) ?? 0) + b.count);
      }
      const buckets: { at: string; count: number }[] = [];
      for (let t = first; t <= last; t += stepMs)
        buckets.push({ at: new Date(t).toISOString(), count: sums.get(t) ?? 0 });
      return { stepSec: input.stepSec, buckets, native, readAt: opts.clock().toISOString() };
    },

    view() {
      const caps = store.capabilities();
      return {
        configured: true,
        name: store.name,
        kind: store.kind,
        language: caps.language,
        nativeQuery: caps.nativeQuery,
        retentionDays: caps.retentionDays,
        reachable: failure === null,
        lastRead: lastRead?.toISOString() ?? null,
        error: failure,
      };
    },
  };
};
