// backup.behind (D2): overdue and size drop on one subject are one item, because one action (look
// at the Backups tab) clears both. This week; the pill is the worse of the two flags.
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
    withFlags(ctx, ["overdue", "size-drop"]).map(({ state, flags }) => {
      const name = state.subject.name;
      const overdue = flags.includes("overdue");
      const sizeDrop = flags.includes("size-drop");
      const newest = state.newest;
      const { intervalHours, graceRatio } = state.subject;
      const limit = newest
        ? new Date(newest.at.getTime() + intervalHours * HOUR_MS * (1 + graceRatio))
        : null;
      const what = overdue && sizeDrop ? "overdue and smaller" : overdue ? "overdue" : "smaller";
      return backupItem({
        kind: "backup.behind",
        group: "this-week",
        state,
        flags,
        pill: backupFlagPill(flags[0] ?? "overdue"),
        title: `${name}: backup ${what}`,
        since: overdue ? limit : (newest?.at ?? null),
        sinceWord: overdue ? "past the limit" : "size dropped",
        rankReason: `This week: ${
          overdue && sizeDrop
            ? `the newest backup of ${name} is late and smaller than before`
            : overdue
              ? `the newest backup of ${name} is later than its interval allows`
              : `the newest backup of ${name} is much smaller than before`
        }; one look at the Backups tab covers it.`,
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
