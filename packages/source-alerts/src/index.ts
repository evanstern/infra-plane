// Live-state context source over the alert service (spec 059, FR-011; ADR-0015). It imports the
// core only. Items are never stored and no sender or notifier is contacted by a question: every
// read is the alert service's records at read time, and the version of an item is that read time,
// so a citation is "as of <time>". Two kinds of item: the report (open groups and, when given,
// the detectors), and one item per alert group.
import {
  type AlertService,
  type ContextSourcePort,
  type CurrentVersion,
  type DetectorViewsSource,
  isAlertsError,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
} from "@infra-plane/core";

type GroupView = Awaited<ReturnType<AlertService["group"]>>;

export interface AlertsSourceOptions {
  /** Stable name shown to the operator. Default "alerts". */
  readonly name?: string;
  /** Base URL of this UI, for citation links. Null or absent: items carry no link. */
  readonly uiBaseUrl?: string | null;
  readonly clock?: () => Date;
  /** The detector service; its states join the report. */
  readonly detectors?: DetectorViewsSource;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "live",
  kind: "live",
};

/** Words that make the whole report relevant. */
const REPORT_WORDS = new Set([
  "alert",
  "alerts",
  "alerting",
  "alarm",
  "alarms",
  "firing",
  "paged",
  "pager",
  "notification",
  "notifications",
  "notified",
  "notifier",
  "push",
  "pushed",
  "detector",
  "detectors",
  "heartbeat",
  "heartbeats",
  "idle",
  "stale",
  "silent",
  "incident",
  "incidents",
]);
const GENERIC_NAME_WORDS = new Set(["stack", "host", "vm", "workload", "node", "service", "alert"]);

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

const groupId = (id: string): string => `group/${encodeURIComponent(id)}`;
const locatorOf = (id: string): string => `live:${id}`;

const idOfGroup = (id: string): string | null => {
  const m = /^group\/(.+)$/.exec(id);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1] as string);
  } catch {
    return null;
  }
};

const groupLines = (g: GroupView): string[] => [
  `group ${g.id} | ${g.state} | ${g.severity} | entity ${g.entity ?? "not known"} | key ${g.key} | opened ${g.openedAt}${g.closedAt ? ` | closed ${g.closedAt}` : ""} | route ${g.route ?? "none"}`,
  ...g.alerts.map(
    (a) =>
      `alert ${a.name} | sender ${a.sender} | ${a.status} | ${a.severity} | seen ${a.count} times | first ${a.firstSeen} | last ${a.lastSeen}${a.summary ? ` | ${a.summary}` : ""}`,
  ),
  ...g.checks.map((c) => `check ${c.name} | ${c.state}`),
  ...g.deliveries.map((d) => `push to ${d.notifier} | ${d.outcome} | ${d.at}`),
];

export const createAlertsSource = (
  service: Pick<AlertService, "groups" | "group">,
  options: AlertsSourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  const item = (id: string, title: string, content: string, url: string | null): SourceItem => {
    const at = clock();
    return {
      id,
      title,
      content,
      ref: { locator: locatorOf(id), version: at.toISOString(), url },
      updatedAt: at,
      kind: "live",
    };
  };

  const groupUrl = (id: string): string | null =>
    base ? `${base}/inbox/${encodeURIComponent(`alert.group:${id}`)}` : null;

  const reportItem = async (): Promise<SourceItem> => {
    const open = await service.groups({ state: "open" });
    const detectors = options.detectors?.views() ?? [];
    const failing = detectors.filter((d) => d.state !== "up");
    const lines = [
      `Alerts: ${open.length} open groups (critical ${open.filter((g) => g.severity === "critical").length}, warning ${open.filter((g) => g.severity === "warning").length}, info ${open.filter((g) => g.severity === "info").length})`,
      ...open.flatMap(groupLines),
      ...(detectors.length > 0
        ? [`Detectors: ${detectors.length} declared, ${failing.length} not up`]
        : []),
      ...detectors.map(
        (d) =>
          `detector ${d.name} | ${d.kind} | entity ${d.entity ?? "not known"} | ${d.state} | since ${d.since ?? "not known"} | ${d.reason}`,
      ),
    ];
    return item("report", "Alerts", lines.join("\n"), base ? `${base}/inbox` : null);
  };

  const groupItem = async (id: string): Promise<SourceItem | null> => {
    try {
      const g = await service.group(id);
      return item(
        groupId(id),
        `Alert group on ${g.entity ?? g.key}`,
        groupLines(g).join("\n"),
        groupUrl(id),
      );
    } catch (e) {
      if (isAlertsError(e)) return null;
      throw e;
    }
  };

  return {
    name: options.name ?? "alerts",
    capabilities: () => CAPABILITIES,

    async search(query): Promise<SourceHit[]> {
      const q = wordsOf(query);
      const open = await service.groups({ state: "open" });
      const hits: Omit<SourceHit, "rank">[] = [];
      if (q.some((w) => REPORT_WORDS.has(w))) {
        hits.push({
          id: "report",
          title: "Alerts",
          snippet: `${open.length} open alert groups`,
        });
      }
      const scored = open.map((g) => ({
        g,
        score: Math.max(
          0,
          ...[
            g.key,
            ...(g.entity ? g.entity.replace(/^[a-z]+:/, "").split("/") : []),
            ...g.alerts.map((a) => a.name),
          ].map((n) => nameScore(q, n)),
        ),
      }));
      const matched = scored.filter((x) => x.score > 0);
      const strong = matched.some((x) => x.score >= 10)
        ? matched.filter((x) => x.score >= 10)
        : matched;
      strong.sort((a, b) => b.score - a.score || a.g.id.localeCompare(b.g.id));
      for (const { g } of strong.slice(0, 8)) {
        hits.push({
          id: groupId(g.id),
          title: `Alert group on ${g.entity ?? g.key}`,
          snippet: `${g.severity}, ${g.alerts.length} alerts, ${g.checks.length} checks`,
        });
      }
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id): Promise<SourceItem | null> {
      if (id === "report") return reportItem();
      const gid = idOfGroup(id);
      return gid === null ? null : groupItem(gid);
    },

    async currentVersion(ref: SourceRef): Promise<CurrentVersion> {
      // A live read is always current: its version is the read time. The only other answer is
      // that the group no longer exists.
      const id = ref.locator.replace(/^live:/, "");
      if (id === "report") return { known: true, version: ref.version };
      const gid = idOfGroup(id);
      if (gid === null) return { known: false, reason: "gone" };
      try {
        await service.group(gid);
        return { known: true, version: ref.version };
      } catch (e) {
        return isAlertsError(e)
          ? { known: false, reason: "gone" }
          : { known: false, reason: "unreachable" };
      }
    },
  };
};
