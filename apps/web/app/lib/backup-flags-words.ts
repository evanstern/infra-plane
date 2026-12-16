import type { BackupFlag, ProofSummaryView, SubjectStateView } from "@infra-plane/contracts";
import { BACKUP_FLAGS } from "@infra-plane/contracts";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { joinWhatIsWrong } from "./report-shape";

const DAY_MS = 86_400_000;
const days = (n: number): string => `${n} ${n === 1 ? "day" : "days"}`;

/** What one flag means, in words (spec 158). */
function flagWords(flag: BackupFlag, row: SubjectStateView, nowMs: number): string {
  switch (flag) {
    case "no-backup": {
      // The newest good backup, if the subject ever had one.
      const good = row.recent.find((b) => b.outcome === "ok") ?? row.newest;
      if (good?.outcome !== "ok") return "No backup yet";
      const n = Math.max(1, Math.floor((nowMs - new Date(good.at).getTime()) / DAY_MS));
      return `No backup in ${days(n)}`;
    }
    case "restore-failed":
      return "The last restore failed";
    case "verification-failed":
      return "The store's check failed";
    case "overdue":
      return "The next backup is overdue";
    case "unscheduled":
      return "Not on a schedule";
    case "size-drop":
      return "The last backup is much smaller than before";
    case "unproven":
      return "Never restored";
    case "proof-stale":
      return row.proof.ageDays === null
        ? "Its restore proof is out of date"
        : `Its restore was last proved ${days(Math.floor(row.proof.ageDays))} ago`;
  }
}

/**
 * The flags of a subject as one sentence, most urgent first (the order of BACKUP_FLAGS). Empty
 * when the subject carries no flag.
 */
export function backupFlagWords(row: SubjectStateView, nowMs: number): string {
  return joinWhatIsWrong(
    BACKUP_FLAGS.filter((f) => row.flags.includes(f)).map((f) => flagWords(f, row, nowMs)),
  );
}

/** The restore proof in words: "passed 4d ago", "failed 2h ago" or "never". */
export function backupProofWords(proof: ProofSummaryView, nowMs: number): string {
  if (proof.newestPassed) {
    return proof.ageDays === null ? "passed" : `passed ${Math.floor(proof.ageDays)}d ago`;
  }
  if (proof.newest) return `failed ${formatAgo(proof.newest.performedAt, nowMs)}`;
  return "never";
}
