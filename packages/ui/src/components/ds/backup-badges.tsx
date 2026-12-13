import type { BackupFlag, VerificationView } from "@infra-plane/contracts";
import { useId } from "react";
import { TableHead } from "../ui/table";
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

/** Why the Source check column exists: it is the source's check, not the restore result. */
export const SOURCE_CHECK_DESCRIPTION =
  "The backup source's own integrity check. A restore proof is separate.";

/** The backup source's own integrity check of one backup. "not checked" is neutral, never a warning. */
export function SourceCheckBadge({ verification }: { verification: VerificationView }) {
  return (
    <span title={verification.reason ?? undefined}>
      <StatusBadge family="Source check" state={verification.state} />
    </span>
  );
}

/** The Source check column header, with its description as a tooltip and an accessible description. */
export function SourceCheckHead() {
  const id = useId();
  return (
    <TableHead title={SOURCE_CHECK_DESCRIPTION} aria-describedby={id}>
      Source check
      <span id={id} hidden>
        {SOURCE_CHECK_DESCRIPTION}
      </span>
    </TableHead>
  );
}
