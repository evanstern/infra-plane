// A runbook run's one approval of its commands (ADR-0131). The record lives on the `runbook-run`
// record; the gate reads it to decide whether a `host.command` plan is covered, so the shape and
// the fingerprint are here, below both the run service and the gate.
import { createHash } from "node:crypto";

export type RunApprovalState = "live" | "lapsed" | "ended";

export interface RunApprovalRecord {
  readonly id: string;
  readonly by: { readonly subject: string; readonly issuer: string; readonly displayName: string };
  readonly at: string;
  readonly expiresAt: string;
  readonly covers: readonly { readonly step: number; readonly fingerprint: string }[];
  readonly state: RunApprovalState;
  readonly endedReason?: string | null;
}

/** The fingerprint of a covered command: a hash of the resolved text's hash, the host and the account. */
export const coverFingerprint = (host: string, account: string, commandSha256: string): string =>
  createHash("sha256")
    .update(JSON.stringify([host, account, commandSha256]))
    .digest("hex");

/** True when the approval is live at `now`: not ended, not lapsed by the window. */
export const approvalIsLive = (a: RunApprovalRecord, now: Date): boolean =>
  a.state === "live" && Date.parse(a.expiresAt) > now.getTime();
