// The Inbox's kind list (D1). A slice adds a kind with one module and one line here.
import { alertGroup } from "./kinds/alert-group.js";
import { backupBehind } from "./kinds/backup-behind.js";
import { backupNoBackup } from "./kinds/backup-no-backup.js";
import { backupRestoreFailed } from "./kinds/backup-restore-failed.js";
import { backupUnproven } from "./kinds/backup-unproven.js";
import { backupVerificationFailed } from "./kinds/backup-verification-failed.js";
import { checkDown } from "./kinds/check-down.js";
import { checkSilent } from "./kinds/check-silent.js";
import { delegationSignInNeeded } from "./kinds/delegation-sign-in-needed.js";
import { deployFailed } from "./kinds/deploy-failed.js";
import { deviceUnknown } from "./kinds/device-unknown.js";
import { driftDetected } from "./kinds/drift-detected.js";
import { drillLeftover } from "./kinds/drill-leftover.js";
import { engineUnreachable } from "./kinds/engine-unreachable.js";
import { expiryExpired, expiryExpiring, expiryUpcoming, tunnelDown } from "./kinds/expiry.js";
import { hygieneAttention } from "./kinds/hygiene-attention.js";
import { iacDrifted } from "./kinds/iac-drifted.js";
import { imageUpdate } from "./kinds/image-update.js";
import { incidentOpen } from "./kinds/incident-open.js";
import { memoryExpiring, memoryProposed } from "./kinds/memory.js";
import { networkOutOfSync } from "./kinds/network-out-of-sync.js";
import { planApprovedNotRun } from "./kinds/plan-approved-not-run.js";
import { planPending } from "./kinds/plan-pending.js";
import { researchOpen } from "./kinds/research-open.js";
import { retrospectiveStopped, retrospectiveWeekly } from "./kinds/retrospective.js";
import { runWaiting } from "./kinds/run-waiting.js";
import { sandboxLeftover } from "./kinds/sandbox-leftover.js";
import { scheduleFailed } from "./kinds/schedule-failed.js";
import { secretRotationOverdue } from "./kinds/secret-rotation-overdue.js";
import { storageWillFill } from "./kinds/storage-will-fill.js";
import { vmProposal } from "./kinds/vm-proposal.js";
import type { InboxKind } from "./types.js";

export type { CollectContext, InboxKind, StorageFact } from "./types.js";

export const INBOX_KINDS: readonly InboxKind[] = [
  incidentOpen,
  planPending,
  planApprovedNotRun,
  drillLeftover,
  deployFailed,
  backupVerificationFailed,
  backupRestoreFailed,
  backupNoBackup,
  backupBehind,
  backupUnproven,
  scheduleFailed,
  engineUnreachable,
  checkDown,
  checkSilent,
  driftDetected,
  iacDrifted,
  alertGroup,
  hygieneAttention,
  runWaiting,
  storageWillFill,
  networkOutOfSync,
  imageUpdate,
  researchOpen,
  retrospectiveWeekly,
  retrospectiveStopped,
  sandboxLeftover,
  memoryProposed,
  memoryExpiring,
  secretRotationOverdue,
  expiryUpcoming,
  expiryExpiring,
  expiryExpired,
  tunnelDown,
  vmProposal,
  deviceUnknown,
  delegationSignInNeeded,
];
