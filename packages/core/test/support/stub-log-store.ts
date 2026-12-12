// A scripted LogQueryPort for the log service tests: it records every request, so a test can say
// "no store request was made". Not an adapter; the real fake lives in packages/logs-fake.
import { PortError } from "../../src/ports/errors.js";
import type {
  LogCountBucket,
  LogLinesResult,
  LogQuery,
  LogQueryPort,
  LogStoreCapabilities,
  StoreLogLine,
} from "../../src/ports/log-query.js";

export interface StubLogStore extends LogQueryPort {
  /** Every call, in order: the method and its first argument. */
  readonly requests: { method: string; arg: unknown }[];
  lines: StoreLogLine[];
  /** Throws this on every call while set. */
  failWith: PortError | null;
  caps: LogStoreCapabilities;
}

export const stubLogStore = (lines: StoreLogLine[] = []): StubLogStore => {
  const store: StubLogStore = {
    name: "logs-example",
    kind: "stub",
    requests: [],
    lines,
    failWith: null,
    caps: { nativeQuery: true, language: "StubQL", retentionDays: 30, labels: true },
    capabilities() {
      return { ...store.caps };
    },
    compile(q) {
      return `stub ${JSON.stringify(q.selectors)} ${q.terms.join(",")}`;
    },
    async query(q, _deadline) {
      store.requests.push({ method: "query", arg: q });
      if (store.failWith) throw store.failWith;
      return page(match(store.lines, q), q.limit);
    },
    async countOverTime(q, stepSec, _deadline) {
      store.requests.push({ method: "countOverTime", arg: q });
      if (store.failWith) throw store.failWith;
      const step = stepSec * 1000;
      const counts = new Map<number, number>();
      for (const l of match(store.lines, q)) {
        const k = Math.floor(l.at.getTime() / step) * step;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      return [...counts.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([k, count]): LogCountBucket => ({ at: new Date(k), count }));
    },
    async queryNative(text, from, to, limit, _deadline) {
      store.requests.push({ method: "queryNative", arg: text });
      if (store.failWith) throw store.failWith;
      if (text === "bad")
        throw new PortError("Invalid", `cannot parse query token=${["abcdef", "123456"].join("")}`);
      return page(
        store.lines
          .filter((l) => l.at >= from && l.at <= to)
          .sort((a, b) => b.at.getTime() - a.at.getTime()),
        limit,
      );
    },
  };
  return store;
};

const match = (lines: readonly StoreLogLine[], q: LogQuery): StoreLogLine[] => {
  const groups = q.selectors.filter((g) => g.length > 0);
  return lines
    .filter((l) => {
      if (l.at < q.from || l.at > q.to) return false;
      if (groups.length > 0 && !groups.some((g) => g.every((s) => l.labels[s.label] === s.value)))
        return false;
      const t = l.text.toLowerCase();
      if (!q.terms.every((x) => t.includes(x.toLowerCase()))) return false;
      if (q.excludeTerms.some((x) => t.includes(x.toLowerCase()))) return false;
      return q.level === null || l.level === q.level;
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
};

const page = (all: StoreLogLine[], limit: number): LogLinesResult => ({
  lines: all.slice(0, limit),
  more: all.length > limit,
});
