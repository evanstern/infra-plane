import type { ShareDetail } from "~/lib/api";

/** What the Share layout route hands its tab routes through the outlet context. */
export interface ShareLayoutData {
  detail: ShareDetail;
  /** Some mount probe has the remount capability (no Remount action is offered without it). */
  remountAvailable: boolean;
}
