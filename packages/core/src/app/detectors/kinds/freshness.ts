// `freshness { event, entity, within }` (research R6): the newest Timeline event of that kind for
// that entity must be newer than `within`. Down when it is older or there is none; silent when a
// Timeline source could not be read and no recent event is known, never up on missing data.
import { freshnessDetectorSchema, parseDurationSec } from "@infra-plane/contracts";
import type { DetectorKind } from "../kinds.js";
import { isoText } from "./time.js";

export const freshnessKind: DetectorKind<"freshness"> = {
  kind: "freshness",
  schema: freshnessDetectorSchema,
  params: (c) => ({ event: c.event, within: c.within }),

  async evaluate(c, deps) {
    const withinMs = (parseDurationSec(c.within) ?? 0) * 1000;
    const { at, unreachable } = await deps.newestEvent(c.event, c.entity);
    if (at !== null && deps.now.getTime() - at.getTime() <= withinMs) {
      return {
        state: "up",
        reason: `Last ${c.event} for ${c.entity} at ${isoText(at)}`,
        since: at,
      };
    }
    if (unreachable) {
      return {
        state: "silent",
        reason: `The Timeline could not be read fully, so ${c.event} for ${c.entity} is not known`,
        since: null,
      };
    }
    return {
      state: "down",
      reason:
        at === null
          ? `No ${c.event} for ${c.entity} recorded`
          : `No ${c.event} for ${c.entity} since ${isoText(at)}`,
      since: at === null ? null : new Date(at.getTime() + withinMs),
    };
  },
};
