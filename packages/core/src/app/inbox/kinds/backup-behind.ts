// backup.behind (D2): overdue, size drop and (spec 109) not scheduled on one subject are one item,
// because one action (look at the Backups tab) clears them. This week; the pill is the worst flag.
import type { InboxKind } from "../types.js";
import {
  backupFlagPill,
  backupItem,
  sourceLabel,
  subjectPaths,
  withFlags,
} from "./backup-common.js";

const HOUR_MS = 3_600_000;

export const backupBehind: InboxKind = {
  id: "backup.behind",
  group: "this-week",
  collect: (ctx) =>
    withFlags(ctx, ["overdue", "unscheduled", "size-drop"]).map(({ state, flags }) => {
      const name = state.subject.name;
      const overdue = flags.includes("overdue");
      const sizeDrop = flags.includes("size-drop");
      const unscheduled = flags.includes("unscheduled");
      const newest = state.newest;
      const { intervalHours, graceRatio } = state.subject;
      const limit = newest
        ? new Date(newest.at.getTime() + intervalHours * HOUR_MS * (1 + graceRatio))
        : null;
      const what = [
        ...(overdue ? ["overdue"] : []),
        ...(unscheduled ? ["not scheduled"] : []),
        ...(sizeDrop ? ["smaller"] : []),
      ].join(" and ");
      return backupItem({
        kind: "backup.behind",
        group: "this-week",
        state,
        flags,
        pill: backupFlagPill(flags[0] ?? "overdue"),
        title: `${name}: backup ${what}`,
        since: overdue ? limit : unscheduled ? null : (newest?.at ?? null),
        sinceWord: overdue ? "past the limit" : unscheduled ? "not in any job" : "size dropped",
        rankReason: `This week: ${[
          ...(overdue ? [`the newest backup of ${name} is later than its interval allows`] : []),
          ...(unscheduled ? [`no enabled backup job covers ${name}`] : []),
          ...(sizeDrop ? [`the newest backup of ${name} is much smaller than before`] : []),
        ].join("; ")}; one look at the Backups tab covers it.`,
        action: { label: "Open the Backups tab", href: subjectPaths(state).backupsHref },
        evidence: [
          ...(newest
            ? [
                {
                  fact: `Newest backup ${newest.id} was taken`,
                  source: sourceLabel(newest.sourceName),
                  at: newest.at,
                  stale: state.stale,
                },
              ]
            : []),
          ...(overdue && limit
            ? [
                {
                  fact: `A backup was due by ${limit.toISOString()}`,
                  source: "backups: subject interval",
                  at: limit,
                  stale: state.stale,
                },
              ]
            : []),
          ...(unscheduled
            ? [
                {
                  fact: "No enabled scheduled backup job lists this VM",
                  source: "backups: scheduled jobs",
                  at: ctx.backups.readAt ?? ctx.now,
                  stale: state.stale,
                },
              ]
            : []),
          ...(sizeDrop
            ? [
                {
                  fact: `Sizes of recent backups in bytes, oldest first: ${state.sizeTrend.join(", ")}`,
                  source: newest ? sourceLabel(newest.sourceName) : "backups",
                  at: newest?.at ?? ctx.now,
                  stale: state.stale,
                },
              ]
            : []),
        ],
      });
    }),
};
