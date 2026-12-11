// backup.restore-failed (D2): the newest restore proof failed. Cannot wait; opens the proof.
import { asDate } from "../../../domain/restore-proof.js";
import type { InboxKind } from "../types.js";
import {
  backupFlagPill,
  backupItem,
  proofRow,
  sourceLabel,
  subjectPaths,
  withFlags,
} from "./backup-common.js";

export const backupRestoreFailed: InboxKind = {
  id: "backup.restore-failed",
  group: "cannot-wait",
  collect: (ctx) =>
    withFlags(ctx, ["restore-failed"]).map(({ state, flags }) => {
      const p = state.proof.newest;
      const name = state.subject.name;
      const row = proofRow(state);
      const newest = state.newest;
      return backupItem({
        kind: "backup.restore-failed",
        group: "cannot-wait",
        state,
        flags,
        pill: backupFlagPill("restore-failed"),
        title: `${name}: restoring a backup failed`,
        since: p ? asDate(p.performedAt) : null,
        sinceWord: "failed",
        rankReason: `Cannot wait: the newest restore test of ${name} failed, so its backups may not be usable.`,
        action: { label: "Open the proof", href: subjectPaths(state).backupsHref },
        evidence: [
          ...(row ? [row] : []),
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
        ],
      });
    }),
};
