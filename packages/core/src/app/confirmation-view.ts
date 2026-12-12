// A stored confirmation as the view the wire and the answer view carry (spec 040).
import type { ConfirmationView } from "@infra-plane/contracts";
import type { ConfirmationRecord } from "../domain/answer.js";

/** Lifetime of a pending confirmation (spec 040 decision 7). */
export const CONFIRMATION_TTL_MS = 15 * 60_000;

export const confirmationView = (c: ConfirmationRecord): ConfirmationView => ({
  id: c.id,
  operation: c.operation,
  summary: c.summary,
  records: c.records,
  reasonRequired: c.reasonRequired,
  state: c.state,
  expiresAt: c.expiresAt,
  reason: c.reason,
  canUndo: c.state === "confirmed" && c.undo !== undefined,
  settledAt: c.settledAt,
  ...(c.message === undefined ? {} : { message: c.message }),
  ...(c.mark === undefined ? {} : { mark: c.mark }),
  ...(c.link === undefined ? {} : { link: c.link }),
});
