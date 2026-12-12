// Seeds the `expiry.collect` schedule on first start (spec 065 D5): every `collectEvery`, default
// six hours. It writes only when the store has never held a schedule for the job kind, so an
// operator who pauses or deletes it is not overruled by the next start.
import { parseDurationSec } from "@infra-plane/contracts";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { Cadence } from "../scheduler/cadence.js";
import type { SchedulerService } from "../scheduler/service.js";
import { EXPIRY_COLLECT_JOB_ID } from "./job.js";

export const SEED_ACTOR = { kind: "operator", subject: "seed", issuer: "infra-plane" } as const;

/** `6h` to every 6 hours; whole days and minutes likewise; seconds round up to a minute floor. */
export const cadenceOfEvery = (every: string): Cadence => {
  const sec = parseDurationSec(every) ?? 6 * 3600;
  const minutes = Math.max(5, Math.round(sec / 60));
  if (minutes % 1440 === 0) return { kind: "every", n: minutes / 1440, unit: "days" };
  if (minutes % 60 === 0) return { kind: "every", n: minutes / 60, unit: "hours" };
  return { kind: "every", n: minutes, unit: "minutes" };
};

/** True when a schedule was created. */
export const seedExpirySchedule = async (
  scheduler: Pick<SchedulerService, "create">,
  store: RecordStorePort,
  every: string,
): Promise<boolean> => {
  // Includes tombstones (deleted schedules): the store never forgets one existed.
  const found = await store.query(
    "schedule",
    { where: { jobKind: EXPIRY_COLLECT_JOB_ID } },
    { limit: 1 },
  );
  if (found.items.length > 0) return false;
  await scheduler.create(SEED_ACTOR, {
    title: "Collect expiry readings",
    jobKind: EXPIRY_COLLECT_JOB_ID,
    input: {},
    cadence: cadenceOfEvery(every),
  });
  return true;
};
