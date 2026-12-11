// backup.no-backup (D2): no source holds a successful backup. This week. No plan kind that adds a
// backup job exists yet, so the action opens the Backups tab.
import type { InboxKind } from "../types.js";
import { backupFlagPill, backupItem, subjectPaths, withFlags } from "./backup-common.js";

export const backupNoBackup: InboxKind = {
  id: "backup.no-backup",
  group: "this-week",
  collect: (ctx) =>
    withFlags(ctx, ["no-backup"]).map(({ state, flags }) => {
      const name = state.subject.name;
      const sources = ctx.backups.sources.map((s) => s.name);
      return backupItem({
        kind: "backup.no-backup",
        group: "this-week",
        state,
        flags,
        pill: backupFlagPill("no-backup"),
        title: `${name}: no backup`,
        since: null,
        sinceWord: "no backup seen",
        rankReason: `This week: no backup of ${name} was found in any source that could be read.`,
        action: { label: "Open the Backups tab", href: subjectPaths(state).backupsHref },
        evidence: [
          {
            fact: "No successful backup found",
            source: sources.length > 0 ? `backups: ${sources.join(", ")}` : "backups",
            at: ctx.backups.readAt ?? ctx.now,
            stale: state.stale,
          },
        ],
        note: "Adding a backup job needs a plan kind that does not exist yet.",
      });
    }),
};
