// The period a digest covers (spec 054 R2). Boundaries are wall-clock moments in IP_TIMEZONE:
// "seven days" is seven calendar days, so a week that crosses a DST change is 167 or 169 hours.
// A period is start inclusive, end exclusive.
import { DIGEST_DEFAULT_DAYS, type ReportPeriod } from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import { addLocalDays } from "../scheduler/cadence.js";

export interface PeriodRequest {
  readonly start?: Date;
  readonly end?: Date;
}

/** The period ending at `end` (default `now`) and starting the same local time seven days earlier. */
export const resolvePeriod = (
  now: Date,
  timeZone: string,
  req: PeriodRequest = {},
): ReportPeriod => {
  const end = req.end ?? now;
  const start = req.start ?? addLocalDays(end, -DIGEST_DEFAULT_DAYS, timeZone);
  if (start.getTime() >= end.getTime()) {
    throw new GateError("bad-input", "the period must start before it ends");
  }
  return { start: start.toISOString(), end: end.toISOString(), timeZone };
};

/** True when `at` falls in the period: start inclusive, end exclusive. */
export const inPeriod = (period: ReportPeriod, at: Date | string): boolean => {
  const t = (at instanceof Date ? at : new Date(at)).getTime();
  return t >= Date.parse(period.start) && t < Date.parse(period.end);
};
