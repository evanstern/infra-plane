// `expiry { subject, threshold }` (spec 065 D9): one threshold of one expiry item or tunnel.
// `soon`: down once the item is inside its soon window (and stays down after expiry); `expired`:
// down once `notAfter` has passed; `down`: a tunnel that is down. Each threshold is its own check,
// so the alert routes push once per threshold. A renewal (a later `notAfter`) brings the detector
// back up, which resolves its alert. Silent when the subject has not been read, never up on
// missing data.
import { expiryDetectorSchema } from "@infra-plane/contracts";
import { insideSoon } from "../../expiry/state.js";
import type { DetectorKind } from "../kinds.js";

export const expiryKind: DetectorKind<"expiry"> = {
  kind: "expiry",
  schema: expiryDetectorSchema,
  params: (c) => ({ subject: c.subject, threshold: c.threshold }),

  async evaluate(c, deps) {
    const report = await deps.expiry();
    if (!report) {
      return { state: "silent", reason: "No expiry source is configured", since: null };
    }
    if (c.threshold === "down") {
      const t = report.tunnels.find((x) => x.id === c.subject);
      if (!t)
        return { state: "silent", reason: `Tunnel ${c.subject} has not been read`, since: null };
      if (t.state === "down") {
        return {
          state: "down",
          reason: `Tunnel ${t.subject} last seen ${t.lastSeen ?? "never"}`,
          since: t.lastSeen ? new Date(t.lastSeen) : null,
        };
      }
      return {
        state: t.state === "up" ? "up" : "silent",
        reason: `Tunnel ${t.subject} is ${t.state}`,
        since: null,
      };
    }
    const item = report.items.find((x) => x.id === c.subject);
    if (!item) return { state: "silent", reason: `${c.subject} has not been read`, since: null };
    const notAfter = new Date(item.notAfter);
    const window = report.windows[item.kind];
    const hit =
      c.threshold === "expired" ? item.state === "expired" : insideSoon(notAfter, window, deps.now);
    return hit
      ? {
          state: "down",
          reason:
            c.threshold === "expired"
              ? `${item.subject} expired at ${item.notAfter}`
              : `${item.subject} expires at ${item.notAfter} (${item.daysLeft} days left)`,
          since:
            c.threshold === "expired"
              ? notAfter
              : new Date(notAfter.getTime() - window.soonDays * 86_400_000),
        }
      : { state: "up", reason: `${item.subject} is valid until ${item.notAfter}`, since: null };
  },
};
