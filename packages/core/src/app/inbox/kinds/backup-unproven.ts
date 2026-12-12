// backup.unproven (D2): unproven and proof stale are one item, because one action (record a
// restore proof) clears either. This week; opens the proof form on the Backups tab.
import { asDate } from "../../../domain/restore-proof.js";
import type { InboxKind } from "../types.js";
import { backupFlagPill, backupItem, subjectPaths, withFlags } from "./backup-common.js";

export const backupUnproven: InboxKind = {
  id: "backup.unproven",
  group: "this-week",
  collect: (ctx) =>
    withFlags(ctx, ["unproven", "proof-stale"]).map(({ state, flags }) => {
      const name = state.subject.name;
      const stale = flags.includes("proof-stale");
      const passed = state.proof.newestPassed;
      const at = passed ? asDate(passed.performedAt) : (ctx.backups.readAt ?? ctx.now);
      return backupItem({
        kind: "backup.unproven",
        group: "this-week",
        state,
        flags,
        pill: backupFlagPill(flags[0] ?? "unproven"),
        title: stale ? `${name}: restore proof is old` : `${name}: no restore proof`,
        since: stale ? at : null,
        sinceWord: stale ? "since the last proof" : "never proved",
        rankReason: stale
          ? `This week: the last passed restore test of ${name} is older than the limit.`
          : `This week: no restore test of ${name} has passed, so its backups are unproven.`,
        action: {
          label: "Record a restore proof",
          href: `${subjectPaths(state).backupsHref}#restore-proof`,
        },
        secondary:
          (ctx.drillsConfigured && state.subject.kind === "vm") ||
          (ctx.drillArchiveConfigured && state.subject.kind === "service")
            ? {
                label: "Plan a drill",
                href: `${subjectPaths(state).backupsHref}?plan=drill.run#drills`,
              }
            : null,
        evidence: [
          {
            fact: stale
              ? `Newest passed restore proof is ${state.proof.ageDays} days old`
              : "No passed restore proof recorded",
            source: "restore proofs",
            at,
            stale: false,
          },
        ],
      });
    }),
};
