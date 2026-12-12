// `heartbeat { every, grace? }` (research R6): down when no ping arrived within every + grace of
// the last one; silent when it never pinged and the detector is older than that. Grace defaults to
// 10% of the period, at least a minute (spec Assumptions).
import { heartbeatDetectorSchema, parseDurationSec } from "@infra-plane/contracts";
import type { DetectorKind } from "../kinds.js";
import { isoText } from "./time.js";

export const heartbeatGraceSec = (everySec: number, grace: string | undefined): number =>
  (grace === undefined ? null : parseDurationSec(grace)) ?? Math.max(60, Math.round(everySec / 10));

export const heartbeatKind: DetectorKind<"heartbeat"> = {
  kind: "heartbeat",
  schema: heartbeatDetectorSchema,
  params: (c) => ({ every: c.every, ...(c.grace !== undefined ? { grace: c.grace } : {}) }),

  async evaluate(c, deps) {
    const everySec = parseDurationSec(c.every) ?? 3600;
    const limitMs = (everySec + heartbeatGraceSec(everySec, c.grace)) * 1000;
    const last = await deps.lastPing(c.name);
    if (last === null) {
      const since = new Date(deps.startedAt.getTime() + limitMs);
      return deps.now.getTime() > since.getTime()
        ? { state: "silent", reason: "Never pinged since this service started", since }
        : { state: "up", reason: "Waiting for the first heartbeat", since: deps.startedAt };
    }
    const deadline = new Date(last.getTime() + limitMs);
    return deps.now.getTime() > deadline.getTime()
      ? { state: "down", reason: `No heartbeat since ${isoText(last)}`, since: deadline }
      : { state: "up", reason: `Last heartbeat ${isoText(last)}`, since: last };
  },
};
