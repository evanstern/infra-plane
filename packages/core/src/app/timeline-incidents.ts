// The incident event source and grouping (spec 066 D8). The source maps each incident's own events
// (declared, acknowledged, note, resolved, reopened, postmortem filed) to events of kind
// `incident`; nothing is stored for the Timeline. The grouper adds `incident` to every event that
// belongs to an incident, so the web can draw the incident group row: the incident's own events,
// and the events of its member alert groups, Inbox items and Timeline events.
import type { TimelineEventView, TimelineKind } from "@infra-plane/contracts";
import { compareNewestFirst, isBefore, type TimelineEvent } from "../domain/timeline.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { alertGroupItemId } from "./alerts/types.js";
import {
  INCIDENTS_SOURCE_NAME,
  incidentTimelineEvents,
  readIncidents,
} from "./incidents/service.js";
import { type IncidentRecord, incidentLink } from "./incidents/types.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

const KINDS: readonly TimelineKind[] = ["incident"];

export const createIncidentEventSource = (store: RecordStorePort): EventSource => ({
  name: INCIDENTS_SOURCE_NAME,
  kinds: KINDS,

  async list(q: SourceQuery): Promise<SourceResult> {
    try {
      const all = (await readIncidents(store)).flatMap(incidentTimelineEvents);
      const from = q.from?.getTime();
      const to = q.to?.getTime();
      const kept = all.filter((e) => {
        if (q.kinds !== undefined && !q.kinds.includes(e.kind)) return false;
        const at = Date.parse(e.at);
        if (from !== undefined && at < from) return false;
        if (to !== undefined && at > to) return false;
        if (q.entity !== undefined && e.entity !== q.entity) return false;
        if (q.before && !isBefore(e, q.before)) return false;
        return true;
      });
      return { events: kept.sort(compareNewestFirst).slice(0, q.limit) };
    } catch {
      return { events: [], unreachable: ["incident records"] };
    }
  },
});

export type IncidentGrouper = (events: readonly TimelineEvent[]) => Promise<TimelineEvent[]>;

const decoded = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * Marks the events of a page that belong to an incident. A member alert group's events link to the
 * group's Inbox item; an Inbox item member is matched by that link; a Timeline event member by id.
 * When two incidents hold the same member, the most recently declared wins.
 */
export const createIncidentGrouper =
  (store: RecordStorePort): IncidentGrouper =>
  async (events) => {
    let incidents: IncidentRecord[];
    try {
      incidents = (await readIncidents(store)).sort((a, b) =>
        a.declaredAt < b.declaredAt ? -1 : a.declaredAt > b.declaredAt ? 1 : 0,
      );
    } catch {
      return [...events];
    }
    // Later declarations overwrite earlier ones, so the newest wins.
    const byLink = new Map<string, IncidentRecord>();
    const byEvent = new Map<string, IncidentRecord>();
    for (const i of incidents) {
      for (const m of i.members) {
        if (m.kind === "alert-group") byLink.set(`/inbox/${alertGroupItemId(m.id)}`, i);
        else if (m.kind === "inbox-item") byLink.set(`/inbox/${m.id}`, i);
        else byEvent.set(m.id, i);
      }
    }
    return events.map((e): TimelineEventView => {
      if (e.incident !== undefined) return e;
      const hit = byEvent.get(e.id) ?? (e.link ? byLink.get(decoded(e.link)) : undefined);
      return hit
        ? { ...e, incident: { id: hit.id, title: hit.title, link: incidentLink(hit.id) } }
        : e;
    });
  };
