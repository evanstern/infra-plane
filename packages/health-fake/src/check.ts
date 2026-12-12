// In-memory check source (ADR-0027): serves the contract suite, the tests of the layers above and
// the demo stack. Control methods change it out of band, like an incident would.
import {
  type CheckResult,
  type CheckSourceCapabilities,
  type CheckSourcePort,
  MAX_CHECK_RESULTS,
  PortError,
  type SourceCheck,
  type SourceCheckKind,
} from "@infra-plane/core";

export interface FakeCheckSeed {
  readonly id: string;
  readonly group: string | null;
  readonly name: string;
  readonly kind?: SourceCheckKind;
  /** Default 60. */
  readonly intervalSec?: number;
  /**
   * Results newest first, one character each: `+` success, `-` failure. Results are spaced one
   * interval apart, the newest about half an interval before the read (never more than 30 s).
   */
  readonly pattern: string;
  /** The failed condition text a `-` result carries. Default `[STATUS] == 200`. */
  readonly failedCondition?: string;
}

export interface FakeCheckSourceSeed {
  /** The source name from configuration. */
  readonly name: string;
  readonly kind?: string;
  readonly checks: readonly FakeCheckSeed[];
  readonly clock?: () => Date;
}

export interface FakeCheckSource extends CheckSourcePort {
  /** Replaces the results (`+` / `-`, newest first). */
  setPattern(id: string, pattern: string): void;
  /** Puts one new result at the front. */
  push(id: string, result: { success: boolean }): void;
  /** The monitor stops producing results: the newest is `minutes` old and stays put. */
  silence(id: string, opts?: { minutes?: number }): void;
  unsilence(id: string): void;
  /** While on, every call throws Unreachable. */
  setUnreachable(on: boolean): void;
  /** While on, every call throws Forbidden. */
  setForbidden(on: boolean): void;
  dropCapability(capability: keyof CheckSourceCapabilities): void;
}

interface Entry {
  seed: FakeCheckSeed;
  pattern: string;
  silencedAt: Date | null;
}

export const createFakeCheckSource = (seed: FakeCheckSourceSeed): FakeCheckSource => {
  const clock = seed.clock ?? (() => new Date());
  const caps: { -readonly [K in keyof CheckSourceCapabilities]: boolean } = {
    conditions: true,
    interval: true,
    history: true,
  };
  let unreachable = false;
  let forbidden = false;
  const entries = new Map<string, Entry>();
  for (const c of seed.checks) entries.set(c.id, { seed: c, pattern: c.pattern, silencedAt: null });

  const find = (id: string): Entry => {
    const e = entries.get(id);
    if (!e) throw new PortError("Invalid", `no check ${id} in ${seed.name}`);
    return e;
  };
  const gate = (deadline: Date): void => {
    if (unreachable) throw new PortError("Unreachable", `${seed.name} cannot be reached`);
    if (forbidden) throw new PortError("Forbidden", `${seed.name} refused the credential`);
    if (deadline.getTime() <= clock().getTime())
      throw new PortError("Unreachable", `${seed.name} read past its deadline`);
  };

  const view = (e: Entry): SourceCheck => {
    const interval = e.seed.intervalSec ?? 60;
    const now = clock();
    const newest =
      e.silencedAt ?? new Date(now.getTime() - Math.min(30, Math.floor(interval / 2)) * 1000);
    const chars = [...e.pattern].slice(0, caps.history ? MAX_CHECK_RESULTS : 1);
    const results: CheckResult[] = chars.map((ch, i) => {
      const success = ch === "+";
      return {
        at: new Date(newest.getTime() - i * interval * 1000),
        success,
        durationMs: success ? 10 + (i % 7) : 0,
        failedConditions:
          !success && caps.conditions ? [e.seed.failedCondition ?? "[STATUS] == 200"] : [],
        error: null,
      };
    });
    return {
      id: e.seed.id,
      group: e.seed.group,
      name: e.seed.name,
      kind: e.seed.kind ?? "http",
      intervalSec: caps.interval ? interval : null,
      results,
    };
  };

  return {
    name: seed.name,
    kind: seed.kind ?? "fake",
    capabilities: () => ({ ...caps }),
    async listChecks(deadline) {
      gate(deadline);
      return [...entries.values()].map(view);
    },
    setPattern(id, pattern) {
      find(id).pattern = pattern;
    },
    push(id, result) {
      const e = find(id);
      e.pattern = (result.success ? "+" : "-") + e.pattern;
    },
    silence(id, opts) {
      const e = find(id);
      e.silencedAt = new Date(clock().getTime() - (opts?.minutes ?? 30) * 60_000);
    },
    unsilence(id) {
      find(id).silencedAt = null;
    },
    setUnreachable(on) {
      unreachable = on;
    },
    setForbidden(on) {
      forbidden = on;
    },
    dropCapability(capability) {
      caps[capability] = false;
    },
  };
};
