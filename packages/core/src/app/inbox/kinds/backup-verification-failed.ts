// backup.verification-failed (D2): the newest backup failed its verification. Cannot wait; the
// built backup action ("Back up now") lives on the subject's Backups tab.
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

export const backupVerificationFailed: InboxKind = {
  id: "backup.verification-failed",
  group: "cannot-wait",
  collect: (ctx) =>
    withFlags(ctx, ["verification-failed"]).map(({ state, flags }) => {
      const failed = state.recent.find((b) => b.outcome === "ok");
      const checked = failed?.verification.checkedAt ?? null;
      const at = checked ? asDate(checked) : (failed?.at ?? ctx.now);
      const name = state.subject.name;
      const proof = proofRow(state);
      return backupItem({
        kind: "backup.verification-failed",
        group: "cannot-wait",
        state,
        flags,
        pill: backupFlagPill("verification-failed"),
        title: `${name}: newest backup failed verification`,
        since: failed ? at : null,
        sinceWord: "failed verification",
        rankReason: `Cannot wait: the newest backup of ${name} failed verification, so it cannot be trusted.`,
        action: { label: "Back up now", href: subjectPaths(state).backupsHref },
        evidence: [
          ...(failed
            ? [
                {
                  fact: `Backup ${failed.id} failed verification${
                    failed.verification.reason ? `: ${failed.verification.reason}` : ""
                  }`,
                  source: sourceLabel(failed.sourceName),
                  at,
                  stale: state.stale,
                },
                {
                  fact: `Backup ${failed.id} was taken`,
                  source: sourceLabel(failed.sourceName),
                  at: failed.at,
                  stale: state.stale,
                },
              ]
            : []),
          ...(proof ? [proof] : []),
        ],
      });
    }),
};
