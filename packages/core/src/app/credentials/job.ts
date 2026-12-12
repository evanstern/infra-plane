// The `credentials.revoke-retry` job kind (spec 115 D7, effect record): tries every credential whose
// revoke failed, until it has expired. Rows hold counts and words only.
import { z } from "zod";
import { defineJob, type JobKind } from "../scheduler/job-types.js";
import type { CredentialService } from "./service.js";

export const CREDENTIALS_REVOKE_RETRY_JOB_ID = "credentials.revoke-retry";

export const createCredentialsRevokeRetryJob = (
  service: Pick<CredentialService, "retryRevocations">,
): JobKind =>
  defineJob({
    id: CREDENTIALS_REVOKE_RETRY_JOB_ID,
    title: "Retry credential revocations",
    input: z.object({}).strict(),
    effect: "record",
    async run() {
      const r = await service.retryRevocations();
      return {
        outcome: r.failed > 0 ? "failed" : "succeeded",
        summary: `${r.checked} open credential(s): ${r.revoked} revoked, ${r.expired} expired, ${r.failed} still failing`,
        rows: [{ checked: r.checked, revoked: r.revoked, expired: r.expired, failed: r.failed }],
      };
    },
  });
