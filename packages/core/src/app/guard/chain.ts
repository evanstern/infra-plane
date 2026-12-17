// The guard chain (spec 173 D3, D4): the adapters of `IP_GUARD` in order, run over every text. Every
// adapter runs (no short circuit, except that a block ends the chain) and the worst verdict wins,
// block over flag over pass, with the reasons merged. A text longer than an adapter's `maxChars` is
// cut in chunks that overlap by 200 characters and the worst chunk wins; spans are mapped back to
// the full text. An adapter that throws or times out counts by the stage's failure mode: `closed`
// is a flag with reason `guard-unavailable` (taint, never a block), `open` is a pass that keeps the
// reason as an audit note. The chain only ever raises the bar.
import {
  GUARD_STAGES,
  type GuardFailMode,
  type GuardReason,
  type GuardRequest,
  type GuardSpan,
  type GuardStage,
  type GuardVerdict,
  worseDecision,
} from "@infra-plane/contracts";
import type { GuardPort } from "../../ports/guard.js";

export const GUARD_DEFAULT_MAX_CHARS = 4000;
export const GUARD_CHUNK_OVERLAP = 200;
export const GUARD_DEFAULT_TIMEOUT_MS = 5000;
/** The reason an adapter fault leaves behind. */
export const GUARD_UNAVAILABLE = "guard-unavailable";

export const DEFAULT_GUARD_FAIL: Readonly<Record<GuardStage, GuardFailMode>> = {
  input: "open",
  tool_result: "closed",
  output: "open",
  memory: "closed",
};

export interface GuardChainAdapter {
  readonly id: string;
  readonly guard: GuardPort;
  /** Longest text one call gets; longer text is chunked. Default 4000. */
  readonly maxChars?: number;
}

export interface GuardChainOptions {
  readonly adapters: readonly GuardChainAdapter[];
  readonly fail?: Partial<Readonly<Record<GuardStage, GuardFailMode>>>;
  /** Per adapter call, in milliseconds. A timeout is an error. Default 5000. */
  readonly timeoutMs?: number;
  readonly maxChars?: number;
  readonly clock?: () => number;
}

export interface GuardChain extends GuardPort {
  /** False when no adapter is configured: every text passes. */
  readonly enabled: boolean;
  /** The adapter ids, in order. */
  readonly ids: readonly string[];
  readonly fail: Readonly<Record<GuardStage, GuardFailMode>>;
}

/** Cuts `text` into pieces of at most `max` characters that overlap by `overlap`. */
export const chunkText = (
  text: string,
  max: number,
  overlap = GUARD_CHUNK_OVERLAP,
): { readonly offset: number; readonly text: string }[] => {
  if (text.length <= max) return [{ offset: 0, text }];
  const step = Math.max(1, max - Math.min(overlap, max - 1));
  const out: { offset: number; text: string }[] = [];
  for (let offset = 0; ; offset += step) {
    out.push({ offset, text: text.slice(offset, offset + max) });
    if (offset + max >= text.length) return out;
  }
};

class GuardTimeout extends Error {
  constructor() {
    super("the guard adapter did not answer in time");
    this.name = "GuardTimeout";
  }
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new GuardTimeout()), ms);
    p.then(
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

const PASS: GuardVerdict = { decision: "pass", reasons: [], spans: [], adapter: "off", ms: 0 };

export const createGuardChain = (options: GuardChainOptions): GuardChain => {
  const adapters = options.adapters;
  const timeoutMs = options.timeoutMs ?? GUARD_DEFAULT_TIMEOUT_MS;
  const now = options.clock ?? (() => performance.now());
  const fail = { ...DEFAULT_GUARD_FAIL, ...options.fail } as Record<GuardStage, GuardFailMode>;
  for (const s of GUARD_STAGES) fail[s] ??= DEFAULT_GUARD_FAIL[s];
  const ids = adapters.map((a) => a.id);

  /** One adapter over the whole text: its chunks merged, the worst winning. */
  const runAdapter = async (a: GuardChainAdapter, req: GuardRequest): Promise<GuardVerdict> => {
    const max = a.maxChars ?? options.maxChars ?? GUARD_DEFAULT_MAX_CHARS;
    let decision: GuardVerdict["decision"] = "pass";
    const reasons: GuardReason[] = [];
    const spans: GuardSpan[] = [];
    let ms = 0;
    for (const chunk of chunkText(req.text, max)) {
      const v = await withTimeout(a.guard.check({ ...req, text: chunk.text }), timeoutMs);
      decision = worseDecision(decision, v.decision);
      reasons.push(...v.reasons);
      ms += v.ms;
      for (const s of v.spans) {
        spans.push({
          ...s,
          start: Math.min(req.text.length, s.start + chunk.offset),
          end: Math.min(req.text.length, s.end + chunk.offset),
        });
      }
      if (decision === "block") break;
    }
    return { decision, reasons, spans, adapter: a.id, ms };
  };

  return {
    enabled: adapters.length > 0,
    ids,
    fail,
    async check(req: GuardRequest): Promise<GuardVerdict> {
      if (adapters.length === 0) return PASS;
      const started = now();
      let decision: GuardVerdict["decision"] = "pass";
      const reasons = new Map<string, GuardReason>();
      const spans = new Map<string, GuardSpan>();
      for (const a of adapters) {
        let v: GuardVerdict;
        try {
          v = await runAdapter(a, req);
        } catch {
          // An adapter fault: the stage's mode decides, and never to a block.
          const closed = fail[req.stage] === "closed";
          const reason: GuardReason = {
            code: GUARD_UNAVAILABLE,
            message: closed
              ? `The ${a.id} guard could not screen this text, and this stage fails closed.`
              : `The ${a.id} guard could not screen this text; this stage fails open.`,
          };
          reasons.set(`${reason.code}:${a.id}`, reason);
          if (closed) decision = worseDecision(decision, "flag");
          continue;
        }
        decision = worseDecision(decision, v.decision);
        for (const r of v.reasons) reasons.set(`${r.code}:${r.message}`, r);
        for (const s of v.spans) spans.set(`${s.start}:${s.end}:${s.code ?? ""}`, s);
        if (v.decision === "block") break;
      }
      return {
        decision,
        reasons: [...reasons.values()],
        spans: [...spans.values()].sort((x, y) => x.start - y.start || x.end - y.end),
        adapter: ids.join("+").slice(0, 64) || "chain",
        ms: Math.max(0, now() - started),
      };
    },
  };
};
