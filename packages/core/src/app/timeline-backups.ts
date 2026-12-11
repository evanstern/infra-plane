// The backup event source (spec 043): maps the backup service's cached backups to `backup.run`
// events. It reads the cache only, so a timeline read never waits on a backup source; a source that
// is down is named in `unreachable` while its last good backups still show.
import type { TimelineOutcome } from "@infra-plane/contracts";
import type { Backup } from "../domain/backups.js";
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  parseEntityKey,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { BackupService } from "./backups.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const BACKUP_SOURCE_NAME = "backups";

const OUTCOMES: Readonly<Record<Backup["outcome"], TimelineOutcome>> = {
  ok: "ok",
  failed: "failed",
  "in-progress": "running",
};

const mapBackup = (b: Backup): TimelineEvent => {
  const entity: EntityKey | null = parseEntityKey(b.subject);
  const outcome = OUTCOMES[b.outcome];
  return {
    id: `backup:${b.sourceName}:${b.id}`,
    at: b.at.toISOString(),
    kind: "backup.run",
    actor: { kind: "system" },
    via: null,
    summary: `Backup of ${b.subject}: ${outcome}`.slice(0, 160),
    entity,
    outcome,
    link: entity ? `/backups/${encodeURIComponent(entity)}` : null,
    source: b.sourceName,
  };
};

export const createBackupEventSource = (backups: Pick<BackupService, "runs">): EventSource => ({
  name: BACKUP_SOURCE_NAME,
  kinds: ["backup.run"],

  async list(q: SourceQuery): Promise<SourceResult> {
    const { runs, unreachable } = backups.runs();
    // Backups are written by the system; an actor filter for anyone else matches nothing.
    if (q.actor !== undefined && q.actor !== "system") return { events: [], unreachable };
    if (q.kinds !== undefined && !q.kinds.includes("backup.run"))
      return { events: [], unreachable };
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const events: TimelineEvent[] = [];
    for (const b of runs) {
      const at = b.at.getTime();
      if (from !== undefined && at < from) continue;
      if (to !== undefined && at > to) continue;
      const e = mapBackup(b);
      if (q.entity !== undefined && e.entity !== q.entity) continue;
      if (q.before && !isBefore(e, q.before)) continue;
      events.push(e);
    }
    // Sorted by the timeline's own order, so a cursor never skips an event of equal time.
    return { events: events.sort(compareNewestFirst).slice(0, q.limit), unreachable };
  },
});
