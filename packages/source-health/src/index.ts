// Live-state context source over the health service (spec 045, FR-010; ADR-0015). It imports the
// core only. Items are never stored and no monitor is contacted by a question: every read is the
// health service's last good state, and the version of an item is the oldest source read time, so
// a citation is "as of <time>" and an unreachable source is said to be unreachable in the text.
// Two kinds of item: the whole report, and one item per entity that has a check, finding or host
// metric (its checks include those of everything below it).
import {
  type ContextSourcePort,
  type CurrentVersion,
  type HealthService,
  isGateError,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
} from "@infra-plane/core";

type Report = ReturnType<HealthService["report"]>;
type View = Pick<Report, "checks" | "findings" | "metrics" | "sources">;

export interface HealthSourceOptions {
  /** Stable name shown to the operator. Default "health". */
  readonly name?: string;
  /** Base URL of this UI, for citation links. Null or absent: items carry no link. */
  readonly uiBaseUrl?: string | null;
  readonly clock?: () => Date;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "live",
  kind: "live",
};

/** Words that make the whole report relevant. */
const REPORT_WORDS = new Set([
  "health",
  "healthy",
  "unhealthy",
  "check",
  "checks",
  "monitor",
  "monitors",
  "monitoring",
  "monitored",
  "down",
  "silent",
  "flapping",
  "failing",
  "failed",
  "failure",
  "failures",
  "outage",
  "outages",
  "finding",
  "findings",
  "alert",
  "alerts",
  "disk",
  "cpu",
  "memory",
  "gatus",
  "beszel",
]);
/** Words too generic to identify one named entity. */
const GENERIC_NAME_WORDS = new Set([
  "stack",
  "stacks",
  "host",
  "hosts",
  "vm",
  "workload",
  "container",
  "check",
  "checks",
  "node",
]);

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const mentions = (textWords: readonly string[], name: string): boolean => {
  const n = wordsOf(name);
  if (n.length === 0) return false;
  for (let i = 0; i + n.length <= textWords.length; i++) {
    if (n.every((w, j) => textWords[i + j] === w)) return true;
  }
  return false;
};

const nameScore = (queryWords: readonly string[], name: string): number => {
  let score = mentions(queryWords, name) ? 10 : 0;
  const set = new Set(queryWords);
  for (const w of wordsOf(name)) {
    if (w.length >= 2 && !GENERIC_NAME_WORDS.has(w) && set.has(w)) score++;
  }
  return score;
};

const pct = (n: number | null): string => (n === null ? "not reported" : `${n}%`);

const entityId = (key: string): string => `entity/${encodeURIComponent(key)}`;
const locatorOf = (id: string): string => `live:${id}`;

const keyOfId = (id: string): string | null => {
  const m = /^entity\/(.+)$/.exec(id);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1] as string);
  } catch {
    return null;
  }
};

const sourceLine = (s: View["sources"][number]): string =>
  s.reachable
    ? `source ${s.name} | kind ${s.kind} | reachable | Read: ${s.readAt ?? "never"}`
    : s.readAt === null
      ? `source ${s.name} | kind ${s.kind} | unreachable | Read: never; the source has not answered yet${s.error ? `: ${s.error}` : ""}`
      : `source ${s.name} | kind ${s.kind} | unreachable | last good read ${s.readAt}${s.error ? `; ${s.error}` : ""}`;

const checkLine = (c: View["checks"][number]): string =>
  [
    `check ${c.name}`,
    `source ${c.source}`,
    `entity ${c.entity ?? "unplaced"}`,
    c.state,
    `since ${c.since ?? "not known"}`,
    c.last
      ? `last ${c.last.success ? "ok" : "failed"} at ${c.last.at}${c.last.message ? ` (${c.last.message})` : ""}`
      : "no result yet",
  ].join(" | ");

const findingLine = (f: View["findings"][number]): string =>
  `finding ${f.kind} | ${f.severity} | entity ${f.entity ?? "unplaced"} | ${f.reason}`;

const hostLine = (m: View["metrics"][number]): string =>
  `host ${m.name} | source ${m.source} | status ${m.status} | cpu ${pct(m.cpuPct)} | mem ${pct(m.memPct)} | disk ${pct(m.diskPct)} | Read: ${m.at}`;

const oldestRead = (sources: View["sources"]): Date | null => {
  const reads = sources.flatMap((s) => (s.readAt ? [Date.parse(s.readAt)] : []));
  return reads.length === 0 ? null : new Date(Math.min(...reads));
};

export const createHealthSource = (
  service: HealthService,
  options: HealthSourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  /** Nothing is monitored when there is no source at all. */
  const empty = (v: View): boolean => v.sources.length === 0;

  const item = (id: string, title: string, content: string, v: View): SourceItem => {
    const at = oldestRead(v.sources) ?? clock();
    return {
      id,
      title,
      content,
      ref: {
        locator: locatorOf(id),
        version: at.toISOString(),
        url: base ? `${base}/estate/reports/health` : null,
      },
      updatedAt: at,
      kind: "live",
    };
  };

  const reportItem = (v: View): SourceItem => {
    const count = (s: string) => v.checks.filter((c) => c.state === s).length;
    const attention = v.checks.filter((c) => c.state !== "up");
    const lines = [
      `Health report: ${v.checks.length} checks (down ${count("down")}, flapping ${count("flapping")}, silent ${count("silent")}, up ${count("up")}), ${v.findings.length} findings, ${v.sources.length} sources`,
      ...v.sources.map(sourceLine),
      ...(attention.length > 0 ? [`Checks that are not up (${attention.length}):`] : []),
      ...attention.map(checkLine),
      ...(v.findings.length > 0 ? [`Findings (${v.findings.length}):`] : []),
      ...v.findings.map(findingLine),
      ...(v.metrics.length > 0 ? [`Host metrics (${v.metrics.length}):`] : []),
      ...v.metrics.map(hostLine),
    ];
    return item("report", "Health report", lines.join("\n"), v);
  };

  const entityItem = (key: string): SourceItem | null => {
    let view: ReturnType<HealthService["entity"]>;
    try {
      view = service.entity(key);
    } catch (e) {
      if (isGateError(e)) return null;
      throw e;
    }
    if (view.checks.length + view.findings.length + view.metrics.length === 0) return null;
    const lines = [
      `Health of ${key}`,
      `Worst state: ${view.worst ?? "none; no checks"}`,
      `Checks (${view.checks.length}):`,
      ...view.checks.map(checkLine),
      ...(view.findings.length > 0 ? [`Findings (${view.findings.length}):`] : []),
      ...view.findings.map(findingLine),
      ...(view.metrics.length > 0 ? [`Host metrics (${view.metrics.length}):`] : []),
      ...view.metrics.map(hostLine),
      ...view.sources.map(sourceLine),
    ];
    return item(entityId(key), `Health of ${key}`, lines.join("\n"), view);
  };

  const entitiesOf = (v: View): string[] => [
    ...new Set(
      [
        ...v.checks.map((c) => c.entity),
        ...v.findings.map((f) => f.entity),
        ...v.metrics.map((m) => m.entity),
      ].filter((e): e is string => e !== null),
    ),
  ];

  return {
    name: options.name ?? "health",
    capabilities: () => CAPABILITIES,

    async search(query): Promise<SourceHit[]> {
      const q = wordsOf(query);
      const v = service.report();
      if (empty(v)) return [];
      const hits: Omit<SourceHit, "rank">[] = [];
      if (q.some((w) => REPORT_WORDS.has(w))) {
        const bad = v.checks.filter((c) => c.state !== "up").length;
        hits.push({
          id: "report",
          title: "Health report",
          snippet: `${v.checks.length} checks, ${bad} not up, ${v.findings.length} findings`,
        });
      }
      // An entity matches by the names in its own key and by the checks and hosts placed on it.
      const scored = entitiesOf(v).map((key) => {
        const names = [
          ...key.replace(/^[a-z]+:/, "").split("/"),
          ...v.checks
            .filter((c) => c.entity === key)
            .flatMap((c) => [c.name, ...(c.group ? [c.group] : [])]),
          ...v.metrics.filter((m) => m.entity === key).map((m) => m.name),
        ];
        return { key, score: Math.max(0, ...names.map((n) => nameScore(q, n))) };
      });
      const matched = scored.filter((x) => x.score > 0);
      const strong = matched.some((x) => x.score >= 10)
        ? matched.filter((x) => x.score >= 10)
        : matched;
      strong.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
      for (const { key } of strong.slice(0, 8)) {
        const e = v.checks.filter((c) => c.entity === key);
        hits.push({
          id: entityId(key),
          title: `Health of ${key}`,
          snippet: `${e.length} checks, ${e.filter((c) => c.state !== "up").length} not up`,
        });
      }
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id): Promise<SourceItem | null> {
      if (id === "report") {
        const v = service.report();
        return empty(v) ? null : reportItem(v);
      }
      const key = keyOfId(id);
      return key === null ? null : entityItem(key);
    },

    async currentVersion(ref: SourceRef): Promise<CurrentVersion> {
      // A live read is always current: its version is the read time, so it is never stale. The
      // only other answer is that the thing no longer exists.
      const id = ref.locator.replace(/^live:/, "");
      if (id === "report") return { known: true, version: ref.version };
      const key = keyOfId(id);
      if (key === null) return { known: false, reason: "gone" };
      try {
        return entityItem(key)
          ? { known: true, version: ref.version }
          : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };
};
