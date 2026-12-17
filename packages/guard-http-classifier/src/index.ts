// guard-http-classifier (spec 173 D2): POSTs `{"text": "..."}` to a configured URL and maps the
// answer's label and score to a decision. It works with any local classifier service that returns
// `{"label": "...", "score": 0.97}` (or a list of those). A label the operator names as risky
// becomes a flag at `flagAt` and a block at `blockAt`; any other label passes. The fetch is
// injected, so tests need no network. The classifier only ever raises the bar.
import { type GuardPort, type GuardRequest, type GuardVerdict, PortError } from "@infra-plane/core";

export interface HttpClassifierOptions {
  readonly url: string;
  /** Labels the classifier uses for risky text (case-insensitive), for example `injection`. */
  readonly riskyLabels: readonly string[];
  /** A risky label with a score at or above this is flagged. Default 0.5. */
  readonly flagAt?: number;
  /** A risky label with a score at or above this is blocked. Default 0.9. */
  readonly blockAt?: number;
  /** One call's deadline. Default 5000. */
  readonly timeoutMs?: number;
  /** Injected for tests; defaults to the global fetch. */
  readonly fetch?: typeof fetch;
  readonly clock?: () => number;
}

interface Scored {
  readonly label: string;
  readonly score: number;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Reads `{label, score}`, a list of them, or a list of lists (a common serving shape). */
const scoredOf = (value: unknown): Scored[] => {
  if (Array.isArray(value)) return value.flatMap(scoredOf);
  if (!isObject(value) || typeof value.label !== "string") return [];
  const score = typeof value.score === "number" && Number.isFinite(value.score) ? value.score : 1;
  return [{ label: value.label, score }];
};

export const createHttpClassifierGuard = (options: HttpClassifierOptions): GuardPort => {
  const flagAt = options.flagAt ?? 0.5;
  const blockAt = options.blockAt ?? 0.9;
  if (!(flagAt > 0 && flagAt <= 1) || !(blockAt >= flagAt && blockAt <= 1)) {
    throw new RangeError("guard classifier thresholds need 0 < flagAt <= blockAt <= 1");
  }
  const risky = new Set(options.riskyLabels.map((l) => l.toLowerCase()));
  const timeoutMs = options.timeoutMs ?? 5000;
  const doFetch = options.fetch ?? fetch;
  const now = options.clock ?? (() => performance.now());
  return {
    async check(req: GuardRequest): Promise<GuardVerdict> {
      const started = now();
      let res: Response;
      try {
        res = await doFetch(options.url, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ text: req.text }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        // Never put the URL or the text in the message.
        throw new PortError("Unreachable", "the guard classifier could not be reached");
      }
      if (!res.ok) {
        throw new PortError("Unreachable", `the guard classifier answered ${res.status}`);
      }
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        throw new PortError("Invalid", "the guard classifier did not answer with JSON");
      }
      const scored = scoredOf(body);
      if (scored.length === 0) {
        throw new PortError("Invalid", "the guard classifier answer has no label");
      }
      let decision: GuardVerdict["decision"] = "pass";
      let top: Scored | null = null;
      for (const s of scored) {
        if (!risky.has(s.label.toLowerCase())) continue;
        if (s.score >= blockAt) decision = "block";
        else if (s.score >= flagAt && decision === "pass") decision = "flag";
        if (s.score >= flagAt && (top === null || s.score > top.score)) top = s;
      }
      return {
        decision,
        reasons:
          top === null
            ? []
            : [
                {
                  code: "classifier",
                  message: `The classifier read the text as ${top.label} (${top.score.toFixed(2)}).`,
                },
              ],
        spans: top === null ? [] : [{ start: 0, end: req.text.length, code: "classifier" }],
        adapter: "http-classifier",
        ms: Math.max(0, now() - started),
      };
    },
  };
};
