// The report event source (spec 054 D5): one `report.written` event per stored agent report,
// "Weekly digest written", linked to the report page. A report is written by the system (a
// schedule's job) or by an operator (write now), so the actor is the record's own.

import { actorKeyOf } from "../domain/audit.js";
import type { TimelineEvent } from "../domain/timeline.js";
import { compareNewestFirst, isBefore } from "../domain/timeline.js";
import type { RecordStorePort } from "../ports/record-store.js";
import type { AgentReportRecord } from "./reports/service.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const REPORT_SOURCE_NAME = "reports";

const PAGE = 100;
const MAX_PAGES = 50;

const TITLES: Readonly<Record<string, string>> = { "weekly-digest": "Weekly digest written" };

export const createReportEventSource = (store: Pick<RecordStorePort, "query">): EventSource => ({
  name: REPORT_SOURCE_NAME,
  kinds: ["report.written"],

  async list(q: SourceQuery): Promise<SourceResult> {
    if (q.kinds !== undefined && !q.kinds.includes("report.written")) return { events: [] };
    // Reports carry no entity; an entity filter matches nothing.
    if (q.entity !== undefined) return { events: [] };
    const events: TimelineEvent[] = [];
    let cursor: string | undefined;
    try {
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await store.query<AgentReportRecord>(
          "agent-report",
          { ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) },
          { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
        );
        for (const r of res.items) {
          if (q.actor !== undefined && actorKeyOf(r.createdBy) !== q.actor) continue;
          const event: TimelineEvent = {
            id: `report:${r.id}`,
            at: r.createdAt.toISOString(),
            kind: "report.written",
            actor: r.createdBy as TimelineEvent["actor"],
            via: null,
            summary: TITLES[r.kind] ?? "Report written",
            entity: null,
            outcome: "ok",
            link: `/agents/reports/${encodeURIComponent(r.id)}`,
            source: REPORT_SOURCE_NAME,
          };
          if (q.before && !isBefore(event, q.before)) continue;
          events.push(event);
        }
        if (res.nextCursor === null) break;
        cursor = res.nextCursor;
      }
    } catch {
      return { events: [], unreachable: [REPORT_SOURCE_NAME] };
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
