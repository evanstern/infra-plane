// In-memory log store (ADR-0033): serves the contract suite, the tests of the layers above and the
// demo stack. Its native language is a tiny one, and `compile` writes it:
//   {label="v", label="v" or label="v"}  (a comma ANDs inside a group, "or" separates groups)
//   "term" -"excluded" level:error
// Control methods change the store out of band, like a collector or an incident would.
import {
  type LabelSelector,
  type LogCountBucket,
  type LogLevel,
  type LogLinesResult,
  type LogQuery,
  type LogQueryPort,
  type LogStoreCapabilities,
  PortError,
  type StoreLogLine,
} from "@infra-plane/core";

export interface FakeLogSeed {
  /** Seconds before the clock at each read, so seeded lines stay as old as intended. */
  readonly ageSec: number;
  readonly labels: Readonly<Record<string, string>>;
  readonly level: LogLevel | null;
  readonly text: string;
}

export interface FakeLogStoreSeed {
  /** The store name from configuration. */
  readonly name: string;
  readonly kind?: string;
  readonly lines: readonly FakeLogSeed[];
  readonly retentionDays?: number;
  readonly clock?: () => Date;
}

export interface FakeLogStore extends LogQueryPort {
  /** Adds one line stamped now (or `at`). */
  add(line: {
    labels: Record<string, string>;
    level: LogLevel | null;
    text: string;
    at?: Date;
  }): void;
  /** While on, every call throws Unreachable. */
  setUnreachable(on: boolean): void;
  /** While on, every call throws Forbidden. */
  setForbidden(on: boolean): void;
  dropCapability(capability: keyof LogStoreCapabilities): void;
}

export const FAKE_LANGUAGE = "FakeQL";
const LEVELS: readonly string[] = ["error", "warn", "info", "debug"];

const quote = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export const compileFake = (q: LogQuery): string => {
  const parts: string[] = [];
  const groups = q.selectors.filter((g) => g.length > 0);
  if (groups.length > 0)
    parts.push(
      `{${groups
        .map((g) => g.map((s) => `${s.label}=${quote(s.value)}`).join(", "))
        .join(" or ")}}`,
    );
  for (const t of q.terms) parts.push(quote(t));
  for (const t of q.excludeTerms) parts.push(`-${quote(t)}`);
  if (q.level) parts.push(`level:${q.level}`);
  return parts.length > 0 ? parts.join(" ") : "*";
};

interface Parsed {
  selectors: readonly (readonly LabelSelector[])[];
  terms: readonly string[];
  excludeTerms: readonly string[];
  level: LogLevel | null;
}

const invalid = (why: string): PortError => new PortError("Invalid", `cannot parse query: ${why}`);

/** Reads a quoted string at `i` (which holds the opening quote); returns it and the next index. */
const readQuoted = (s: string, i: number): [string, number] => {
  let out = "";
  let k = i + 1;
  while (k < s.length) {
    const c = s[k];
    if (c === "\\") {
      out += s[k + 1] ?? "";
      k += 2;
    } else if (c === '"') return [out, k + 1];
    else {
      out += c;
      k++;
    }
  }
  throw invalid("unterminated quote");
};

export const parseFake = (text: string): Parsed => {
  const out = {
    selectors: [] as LabelSelector[][],
    terms: [] as string[],
    excludeTerms: [] as string[],
    level: null as LogLevel | null,
  };
  let i = 0;
  const skip = (): void => {
    while (s[i] === " ") i++;
  };
  const s = text.trim();
  if (s === "*" || s === "") return out;
  skip();
  if (s[i] === "{") {
    i++;
    let group: LabelSelector[] = [];
    for (;;) {
      skip();
      const m = /^([A-Za-z_][\w.-]*)=/.exec(s.slice(i));
      if (!m?.[1]) throw invalid("expected label=value");
      i += m[0].length;
      if (s[i] !== '"') throw invalid("expected a quoted value");
      const [value, next] = readQuoted(s, i);
      group.push({ label: m[1], value });
      i = next;
      skip();
      if (s[i] === "}") {
        i++;
        out.selectors.push(group);
        break;
      }
      if (s[i] === ",") i++;
      else if (s.slice(i, i + 3) === "or ") {
        i += 3;
        out.selectors.push(group);
        group = [];
      } else throw invalid("expected }, ',' or 'or'");
    }
  }
  for (;;) {
    skip();
    if (i >= s.length) break;
    if (s[i] === '"') {
      const [t, next] = readQuoted(s, i);
      out.terms.push(t);
      i = next;
    } else if (s[i] === "-" && s[i + 1] === '"') {
      const [t, next] = readQuoted(s, i + 1);
      out.excludeTerms.push(t);
      i = next;
    } else if (s.startsWith("level:", i)) {
      const m = /^level:(\w+)/.exec(s.slice(i));
      if (!m?.[1] || !LEVELS.includes(m[1])) throw invalid("unknown level");
      out.level = m[1] as LogLevel;
      i += m[0].length;
    } else throw invalid(`unexpected text at ${i}`);
  }
  return out;
};

interface Entry {
  at: Date | null;
  ageSec: number;
  labels: Record<string, string>;
  level: LogLevel | null;
  text: string;
}

export const createFakeLogStore = (seed: FakeLogStoreSeed): FakeLogStore => {
  const clock = seed.clock ?? (() => new Date());
  const caps: { -readonly [K in keyof LogStoreCapabilities]: LogStoreCapabilities[K] } = {
    nativeQuery: true,
    language: FAKE_LANGUAGE,
    retentionDays: seed.retentionDays ?? null,
    labels: true,
  };
  let unreachable = false;
  let forbidden = false;
  const entries: Entry[] = seed.lines.map((l) => ({
    at: null,
    ageSec: l.ageSec,
    labels: { ...l.labels },
    level: l.level,
    text: l.text,
  }));

  const gate = (deadline: Date): void => {
    if (unreachable) throw new PortError("Unreachable", `${seed.name} cannot be reached`);
    if (forbidden) throw new PortError("Forbidden", `${seed.name} refused the credential`);
    if (deadline.getTime() <= clock().getTime())
      throw new PortError("Unreachable", `${seed.name} read past its deadline`);
  };

  const resolve = (): StoreLogLine[] => {
    const now = clock().getTime();
    return entries.map((e) => ({
      at: e.at ?? new Date(now - e.ageSec * 1000),
      labels: e.labels,
      level: e.level,
      text: e.text,
    }));
  };

  const matching = (p: Parsed, from: Date, to: Date): StoreLogLine[] =>
    resolve()
      .filter((l) => {
        const t = l.at.getTime();
        if (t < from.getTime() || t > to.getTime()) return false;
        const groups = p.selectors.filter((g) => g.length > 0);
        if (groups.length > 0 && !groups.some((g) => g.every((s) => l.labels[s.label] === s.value)))
          return false;
        const lower = l.text.toLowerCase();
        if (!p.terms.every((t2) => lower.includes(t2.toLowerCase()))) return false;
        if (p.excludeTerms.some((t2) => lower.includes(t2.toLowerCase()))) return false;
        return p.level === null || l.level === p.level;
      })
      .sort((a, b) => b.at.getTime() - a.at.getTime());

  const page = (all: StoreLogLine[], limit: number): LogLinesResult => ({
    lines: all.slice(0, limit),
    more: all.length > limit,
  });

  return {
    name: seed.name,
    kind: seed.kind ?? "fake",
    capabilities: () => ({ ...caps }),
    compile: compileFake,
    async query(q, deadline) {
      gate(deadline);
      return page(matching(q, q.from, q.to), q.limit);
    },
    async countOverTime(q, stepSec, deadline) {
      gate(deadline);
      const stepMs = Math.max(1, stepSec) * 1000;
      const counts = new Map<number, number>();
      for (const l of matching(q, q.from, q.to)) {
        const k = Math.floor(l.at.getTime() / stepMs) * stepMs;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      const out: { at: Date; count: number }[] = [...counts.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([k, count]) => ({ at: new Date(k), count }));
      return out as LogCountBucket[];
    },
    async queryNative(text, from, to, limit, deadline) {
      gate(deadline);
      if (!caps.nativeQuery) throw new PortError("Unsupported", `${seed.name} has no native query`);
      return page(matching(parseFake(text), from, to), limit);
    },
    add(line) {
      entries.push({
        at: line.at ?? clock(),
        ageSec: 0,
        labels: { ...line.labels },
        level: line.level,
        text: line.text,
      });
    },
    setUnreachable(on) {
      unreachable = on;
    },
    setForbidden(on) {
      forbidden = on;
    },
    dropCapability(capability) {
      if (capability === "nativeQuery") {
        caps.nativeQuery = false;
        caps.language = null;
      } else if (capability === "retentionDays") caps.retentionDays = null;
      else caps.labels = false;
    },
  };
};
