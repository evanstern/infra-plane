import type { BackupFlag, VerificationView } from "@infra-plane/contracts";
import { StatusBadge } from "./status-badge";

/** One flag on a backup subject. The label carries the meaning; colour only adds to it. */
export function BackupFlagBadge({ flag }: { flag: BackupFlag }) {
  return <StatusBadge family="Backup flag" state={flag} />;
}

/** The verification state of one backup, with the reason in the tooltip when there is one. */
export function VerificationBadge({ verification }: { verification: VerificationView }) {
  return (
    <span title={verification.reason ?? undefined}>
      <StatusBadge family="Verification" state={verification.state} />
    </span>
  );
}
