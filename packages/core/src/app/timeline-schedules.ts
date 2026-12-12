// The schedule run event source (spec 047 D8): one `schedule.run` event per finished run
// (succeeded, failed or skipped), linked to the schedule's row on /agents. Runs are written by the
// system, so an actor filter for anyone else matches nothing. Pending and running runs do not show.
import type { TimelineOutcome } from "@infra-plane/contracts";
import { compareNewestFirst, isBefore, type TimelineEvent } from "../domain/timeline.js";
import type { RecordStorePort } from "../ports/record-store.js";
import type { Schedule, ScheduleRun } from "./scheduler/service.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const SCHEDULE_SOURCE_NAME = "schedule-runs";

const OUTCOMES: Readonly<Record<string, TimelineOutcome | null>> = {
  succeeded: "ok",
  failed: "failed",
  skipped: null,
};

const PAGE = 100;
const MAX_PAGES = 50;

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

export const createScheduleEventSource = (
  store: Pick<RecordStorePort, "query" | "get">,
): EventSource => ({
  name: SCHEDULE_SOURCE_NAME,
  kinds: ["schedule.run"],

  async list(q: SourceQuery): Promise<SourceResult> {
    if (q.kinds !== undefined && !q.kinds.includes("schedule.run")) return { events: [] };
    if (q.actor !== undefined && q.actor !== "system") return { events: [] };
    // Runs carry no entity; an entity filter matches nothing.
    if (q.entity !== undefined) return { events: [] };
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const events: TimelineEvent[] = [];
    let cursor: string | undefined;
    const titles = new Map<string, string | null>();
    try {
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await store.query<ScheduleRun>(
          "schedule-run",
          { where: { state: ["succeeded", "failed", "skipped"] } },
          { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
        );
        for (const run of res.items) {
          const at = asDate(run.finishedAt ?? run.createdAt);
          if (from !== undefined && at.getTime() < from) continue;
          if (to !== undefined && at.getTime() > to) continue;
          let title = titles.get(run.scheduleId);
          if (title === undefined) {
            title = (await store.get<Schedule>("schedule", run.scheduleId))?.title ?? null;
            titles.set(run.scheduleId, title);
          }
          const event: TimelineEvent = {
            id: `schedule-run:${run.id}`,
            at: at.toISOString(),
            kind: "schedule.run",
            actor: { kind: "system" },
            via: null,
            summary: `${title ?? "Schedule"}: run ${run.state}`.slice(0, 160),
            entity: null,
            outcome: OUTCOMES[run.state] ?? null,
            link: `/agents#schedule-${run.scheduleId}`,
            source: SCHEDULE_SOURCE_NAME,
          };
          if (q.before && !isBefore(event, q.before)) continue;
          events.push(event);
        }
        if (res.nextCursor === null) break;
        cursor = res.nextCursor;
      }
    } catch {
      return { events: [], unreachable: [SCHEDULE_SOURCE_NAME] };
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
