// Seeds the `credentials.revoke-retry` schedule on first start (spec 115 D7): every five minutes,
// the scheduler's floor. Written once; an operator who pauses or deletes it is not overruled.
import type { RecordStorePort } from "../../ports/record-store.js";
import { SEED_ACTOR } from "../expiry/seed.js";
import type { SchedulerService } from "../scheduler/service.js";
import { CREDENTIALS_REVOKE_RETRY_JOB_ID } from "./job.js";

/** True when a schedule was created. */
export const seedCredentialsRetrySchedule = async (
  scheduler: Pick<SchedulerService, "create">,
  store: RecordStorePort,
): Promise<boolean> => {
  const found = await store.query(
    "schedule",
    { where: { jobKind: CREDENTIALS_REVOKE_RETRY_JOB_ID } },
    { limit: 1 },
  );
  if (found.items.length > 0) return false;
  await scheduler.create(SEED_ACTOR, {
    title: "Retry credential revocations",
    jobKind: CREDENTIALS_REVOKE_RETRY_JOB_ID,
    input: {},
    cadence: { kind: "every", n: 5, unit: "minutes" },
  });
  return true;
};
