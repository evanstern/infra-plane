// The alerts event source (spec 059, FR-010): maps the stored alert, alert-group and notification
// records to `alert.fired`, `alert.resolved` and `notification.sent` events. Nothing is stored for
// the Timeline: a fired alert is its first-seen time, a resolved one its resolved time, and a push
// is each attempt's record. A group a detector check opened has no alert record, so the group is
// the event (the actor is the system either way: the Actor schema has no sender kind, so the
// summary names the sender, which is also how the Timeline filters read it).
import type { TimelineKind, TimelineOutcome } from "@infra-plane/contracts";
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  parseEntityKey,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { RecordStorePort, RecordType, StoredRecord } from "../ports/record-store.js";
import type { AlertGroupRecord, AlertRecord, NotificationRecord } from "./alerts/types.js";
import { alertGroupItemId } from "./alerts/types.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const ALERTS_SOURCE_NAME = "alerts";

const KINDS: readonly TimelineKind[] = ["alert.fired", "alert.resolved", "notification.sent"];
const PAGE = 100;
const MAX_PAGES = 50;
const SUMMARY_MAX = 160;

const clip = (s: string): string => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= SUMMARY_MAX ? flat : `${flat.slice(0, SUMMARY_MAX - 1)}…`;
};

const linkOf = (groupId: string): string | null =>
  groupId === "" || groupId === "test"
    ? null
    : `/inbox/${encodeURIComponent(alertGroupItemId(groupId))}`;

const entityOf = (key: string | null): EntityKey | null =>
  key === null ? null : parseEntityKey(key);

/** Which opening of its fingerprint an alert record is: the id ends `:<n>` (n counts reopenings). */
const reopening = (a: AlertRecord): string => a.id.slice(a.id.lastIndexOf(":") + 1);

/** What a push was about: the group's key, or `test` for a test push. */
const groupLabel = (groupId: string, groups: ReadonlyMap<string, AlertGroupRecord>): string =>
  groupId === "test" ? "a test" : (groups.get(groupId)?.key ?? groupId);

export const alertEvents = (a: AlertRecord): TimelineEvent[] => {
  const base = {
    actor: { kind: "system" } as const,
    via: null,
    entity: entityOf(a.entity),
    link: linkOf(a.groupId),
    source: ALERTS_SOURCE_NAME,
  };
  const out: TimelineEvent[] = [
    {
      ...base,
      id: `alert:${a.id}:fired`,
      at: a.firstSeen,
      kind: "alert.fired",
      summary: clip(
        `Alert ${a.name} (${a.severity}) from sender ${a.sender} [${a.fingerprint}, opening ${reopening(a)}]`,
      ),
      outcome: null,
    },
  ];
  if (a.status === "resolved" && a.resolvedAt !== null) {
    const stale = a.resolution === "stale";
    out.push({
      ...base,
      id: `alert:${a.id}:resolved`,
      at: a.resolvedAt,
      kind: "alert.resolved",
      summary: clip(
        stale
          ? `Alert ${a.name} from sender ${a.sender} resolved as stale: not repeated in time [${a.fingerprint}, opening ${reopening(a)}]`
          : `Alert ${a.name} from sender ${a.sender} resolved [${a.fingerprint}, opening ${reopening(a)}]`,
      ),
      outcome: stale ? "unknown" : "ok",
    });
  }
  return out;
};

const detectorGroupEvents = (g: AlertGroupRecord): TimelineEvent[] => {
  if (g.source !== "detector") return [];
  const base = {
    actor: { kind: "system" } as const,
    via: null,
    entity: entityOf(g.entity),
    link: linkOf(g.id),
    source: ALERTS_SOURCE_NAME,
  };
  const out: TimelineEvent[] = [
    {
      ...base,
      id: `alert-group:${g.id}:fired`,
      at: g.openedAt,
      kind: "alert.fired",
      summary: clip(`Detector check failing on ${g.entity ?? g.key} (${g.severity}) [${g.key}]`),
      outcome: null,
    },
  ];
  if (g.state === "closed" && g.closedAt !== null) {
    out.push({
      ...base,
      id: `alert-group:${g.id}:resolved`,
      at: g.closedAt,
      kind: "alert.resolved",
      summary: clip(`Detector check recovered on ${g.entity ?? g.key} [${g.key}]`),
      outcome: "ok",
    });
  }
  return out;
};

const notificationEvent = (
  n: NotificationRecord,
  groups: ReadonlyMap<string, AlertGroupRecord>,
): TimelineEvent => {
  const outcome: TimelineOutcome = n.outcome === "sent" ? "ok" : "failed";
  return {
    id: `notification:${n.id}`,
    at: n.at,
    kind: "notification.sent",
    actor: { kind: "system" },
    via: null,
    summary: clip(
      `Push to ${n.notifier} (${n.reason}, attempt ${n.attempt}, route ${n.route === "" ? "none" : n.route}) for ${groupLabel(n.groupId, groups)}: ${n.outcome}${
        n.error ? ` (${n.error})` : ""
      }`,
    ),
    entity: entityOf(groups.get(n.groupId)?.entity ?? null),
    outcome,
    link: linkOf(n.groupId),
    source: ALERTS_SOURCE_NAME,
  };
};

const readAll = async <T extends StoredRecord>(
  store: RecordStorePort,
  type: RecordType,
  filter: { from?: Date; to?: Date } = {},
): Promise<T[]> => {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await store.query<T>(type, filter, {
      limit: PAGE,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    out.push(...res.items);
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out;
};

export const createAlertEventSource = (full: RecordStorePort): EventSource => ({
  name: ALERTS_SOURCE_NAME,
  kinds: KINDS,

  async list(q: SourceQuery): Promise<SourceResult> {
    // Events are written by the system; an actor filter for anyone else matches nothing.
    if (q.actor !== undefined && q.actor !== "system") return { events: [] };
    const wanted = (k: TimelineKind): boolean => q.kinds === undefined || q.kinds.includes(k);
    if (!KINDS.some(wanted)) return { events: [] };
    try {
      const events: TimelineEvent[] = [];
      if (wanted("alert.fired") || wanted("alert.resolved")) {
        for (const a of await readAll<AlertRecord>(full, "alert")) events.push(...alertEvents(a));
        for (const g of await readAll<AlertGroupRecord>(full, "alert-group")) {
          events.push(...detectorGroupEvents(g));
        }
      }
      if (wanted("notification.sent")) {
        const groups = new Map(
          (await readAll<AlertGroupRecord>(full, "alert-group")).map((g) => [g.id, g]),
        );
        const range = {
          ...(q.from ? { from: q.from } : {}),
          ...(q.to ? { to: q.to } : {}),
        };
        for (const n of await readAll<NotificationRecord>(full, "notification", range)) {
          events.push(notificationEvent(n, groups));
        }
      }
      const from = q.from?.getTime();
      const to = q.to?.getTime();
      const kept = events.filter((e) => {
        if (!wanted(e.kind)) return false;
        const at = Date.parse(e.at);
        if (from !== undefined && at < from) return false;
        if (to !== undefined && at > to) return false;
        if (q.entity !== undefined && e.entity !== q.entity) return false;
        if (q.before && !isBefore(e, q.before)) return false;
        return true;
      });
      return { events: kept.sort(compareNewestFirst).slice(0, q.limit) };
    } catch {
      return { events: [], unreachable: ["alerts records"] };
    }
  },
});
