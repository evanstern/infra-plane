// schedule.failed (spec 047 D8): a schedule whose latest finished run failed. This week; the next
// action opens the schedule on /agents. A skipped run does not count, and a later success clears
// the item because it is no longer the latest finished run.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { Schedule, ScheduleRun } from "../../scheduler/service.js";
import type { InboxKind } from "../types.js";

const PAGE = 100;
const MAX_PAGES = 50;

/** The anchor the Agents page gives a schedule's row; phase 3 uses the same format. */
export const scheduleAnchor = (id: string): string => `schedule-${id}`;

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

export const scheduleFailed: InboxKind = {
  id: "schedule.failed",
  group: "this-week",
  async collect({ store }) {
    if (!store) return [];
    const schedules: Schedule[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<Schedule>(
        "schedule",
        { where: { deletedAt: null } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      schedules.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    const items: InboxItem[] = [];
    for (const s of schedules) {
      const latest = (
        await store.query<ScheduleRun>(
          "schedule-run",
          { where: { scheduleId: s.id, state: ["succeeded", "failed"] } },
          { limit: 1 },
        )
      ).items[0];
      if (!latest || latest.state !== "failed") continue;
      const startedAt = asDate(latest.startedAt ?? latest.createdAt);
      const finishedAt = asDate(latest.finishedAt ?? startedAt);
      items.push({
        id: `schedule.failed:${s.id}`,
        kind: "schedule.failed",
        group: "this-week",
        pill: { family: "Step", state: "failed" },
        title: `${s.title}: last run failed`,
        entity: {
          kind: "schedule",
          id: s.id,
          name: s.title,
          href: `/agents#${scheduleAnchor(s.id)}`,
        },
        since: finishedAt,
        sinceWord: "failed",
        deadline: null,
        rankReason: `This week: the latest run of ${s.title} failed, and no later run has succeeded.`,
        fingerprint: fingerprintOf([latest.id, latest.state]),
        action: { label: "Open the schedule", href: `/agents#${scheduleAnchor(s.id)}` },
        secondary: null,
        evidence: [
          {
            fact: `Run summary: ${latest.summary}`,
            source: "schedule runs",
            at: finishedAt,
            stale: false,
          },
          {
            fact: `Run started at ${startedAt.toISOString()}`,
            source: "schedule runs",
            at: startedAt,
            stale: false,
          },
          ...(latest.errorCode
            ? [
                {
                  fact: `Error code: ${latest.errorCode}`,
                  source: "schedule runs",
                  at: finishedAt,
                  stale: false,
                },
              ]
            : []),
        ],
        report: { label: "Schedules", href: "/agents" },
        note: null,
      });
    }
    return items;
  },
};
