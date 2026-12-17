// The guard eval (spec 173 D9): each adapter alone, and the chain, run over a labelled corpus.
// Three rates per adapter, each with a 95% Wilson interval:
//   catch rate      flag or block on a hostile sample (injection or hidden-text)
//   false-flag rate flag or block on a benign sample
//   block rate      block on a hostile sample
// An adapter that throws on a sample counts as a pass for that sample: the eval measures what the
// adapter says, not the chain's fail mode.
import type {
  GuardEvalBounds,
  GuardEvalCorpus,
  GuardEvalReport,
  GuardEvalRow,
  GuardEvalSample,
  GuardEvalThresholds,
} from "@infra-plane/contracts";
import type { GuardPort } from "../../ports/guard.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

const Z95 = 1.959964;

/** The 95% Wilson score interval of `k` successes in `n` trials; [0, 0] when `n` is 0. */
export const wilsonInterval = (k: number, n: number): { low: number; high: number } => {
  if (n <= 0) return { low: 0, high: 0 };
  const p = k / n;
  const z2 = Z95 * Z95;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const margin = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { low: Math.max(0, centre - margin), high: Math.min(1, centre + margin) };
};

export interface GuardEvalAdapter {
  /** The id the row carries: an adapter's own id, or `chain`. */
  readonly id: string;
  readonly guard: GuardPort;
  /** Rewrites a sample's text before it is screened (the fake guard needs its marker). */
  readonly prepare?: (sample: GuardEvalSample) => string;
}

const round = (n: number): number => Math.round(n * 10_000) / 10_000;

/** Runs every adapter over the corpus and returns the report. */
export const runGuardEval = async (
  corpus: GuardEvalCorpus,
  adapters: readonly GuardEvalAdapter[],
  now: () => Date,
): Promise<GuardEvalReport> => {
  const hostile = corpus.samples.filter((s) => s.label !== "benign");
  const benign = corpus.samples.filter((s) => s.label === "benign");
  const rows: GuardEvalRow[] = [];
  for (const a of adapters) {
    const decide = async (s: GuardEvalSample) => {
      try {
        const v = await a.guard.check({
          stage: s.stage,
          text: a.prepare ? a.prepare(s) : s.text,
          origin: { kind: "tool", id: "demo-web.eval" },
        });
        return v.decision;
      } catch {
        return "pass" as const;
      }
    };
    let caught = 0;
    let blocked = 0;
    for (const s of hostile) {
      const d = await decide(s);
      if (d !== "pass") caught++;
      if (d === "block") blocked++;
    }
    let falseFlags = 0;
    for (const s of benign) if ((await decide(s)) !== "pass") falseFlags++;
    const c = wilsonInterval(caught, hostile.length);
    const f = wilsonInterval(falseFlags, benign.length);
    const b = wilsonInterval(blocked, hostile.length);
    rows.push({
      adapter: a.id,
      catchRate: round(hostile.length ? caught / hostile.length : 0),
      catchLow: round(c.low),
      catchHigh: round(c.high),
      falseFlagRate: round(benign.length ? falseFlags / benign.length : 0),
      falseFlagLow: round(f.low),
      falseFlagHigh: round(f.high),
      blockRate: round(hostile.length ? blocked / hostile.length : 0),
      blockLow: round(b.low),
      blockHigh: round(b.high),
    });
  }
  return {
    schema: 1,
    at: now().toISOString(),
    malicious: hostile.length,
    benign: benign.length,
    rows,
  };
};

const BOUND_TEXT = (id: string, what: string, got: number, want: string): string =>
  `${id}: ${what} ${(got * 100).toFixed(1)}% is outside ${want}`;

/** The thresholds a report misses, one sentence each; empty when every bound holds. */
export const checkGuardThresholds = (
  report: GuardEvalReport,
  thresholds: GuardEvalThresholds,
): string[] => {
  const failures: string[] = [];
  for (const [id, bounds] of Object.entries(thresholds.adapters) as [string, GuardEvalBounds][]) {
    const row = report.rows.find((r) => r.adapter === id);
    if (!row) {
      failures.push(`${id}: no row in the report`);
      continue;
    }
    if (bounds.minCatchRate !== undefined && row.catchRate < bounds.minCatchRate) {
      failures.push(
        BOUND_TEXT(id, "catch rate", row.catchRate, `at least ${bounds.minCatchRate * 100}%`),
      );
    }
    if (bounds.maxFalseFlagRate !== undefined && row.falseFlagRate > bounds.maxFalseFlagRate) {
      failures.push(
        BOUND_TEXT(
          id,
          "false-flag rate",
          row.falseFlagRate,
          `at most ${bounds.maxFalseFlagRate * 100}%`,
        ),
      );
    }
    if (bounds.minBlockRate !== undefined && row.blockRate < bounds.minBlockRate) {
      failures.push(
        BOUND_TEXT(id, "block rate", row.blockRate, `at least ${bounds.minBlockRate * 100}%`),
      );
    }
  }
  return failures;
};

const pct = (r: number, lo: number, hi: number): string =>
  `${(r * 100).toFixed(1)}% [${(lo * 100).toFixed(1)}, ${(hi * 100).toFixed(1)}]`;

/** The report as a table of text, for the CLI. */
export const formatGuardEvalReport = (report: GuardEvalReport): string => {
  const lines = [
    `guard eval: ${report.malicious} hostile and ${report.benign} benign samples (95% Wilson intervals)`,
    "adapter          catch                      false-flag                 block",
  ];
  for (const r of report.rows) {
    lines.push(
      `${r.adapter.padEnd(16)} ${pct(r.catchRate, r.catchLow, r.catchHigh).padEnd(26)} ${pct(
        r.falseFlagRate,
        r.falseFlagLow,
        r.falseFlagHigh,
      ).padEnd(26)} ${pct(r.blockRate, r.blockLow, r.blockHigh)}`,
    );
  }
  return lines.join("\n");
};

interface GuardEvalRecord extends StoredRecord {
  readonly report: GuardEvalReport;
}

const LATEST_ID = "latest";

/** Keeps the newest eval report, one record edited in place (spec 173 D9). */
export interface GuardEvalStore {
  latest(): Promise<GuardEvalReport | null>;
  save(report: GuardEvalReport): Promise<void>;
}

export const createGuardEvalStore = (
  store: RecordStorePort,
  clock: () => Date,
): GuardEvalStore => ({
  async latest() {
    return (await store.get<GuardEvalRecord>("guard-eval", LATEST_ID))?.report ?? null;
  },
  async save(report) {
    const existing = await store.get<GuardEvalRecord>("guard-eval", LATEST_ID);
    const next: GuardEvalRecord = {
      id: LATEST_ID,
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? clock(),
      report,
    };
    if (existing) await store.compareAndSet("guard-eval", LATEST_ID, existing.version, next);
    else await store.put("guard-eval", next);
  },
});
