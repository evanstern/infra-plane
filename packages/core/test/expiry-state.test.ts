// Spec 065 T001: states and windows (D6, D7).
import { describe, expect, it } from "vitest";
import {
  deriveExpiryState,
  deriveTunnelState,
  insideSoon,
  layerWindows,
  windowProblems,
} from "../src/app/expiry/state.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const DAY = 86_400_000;
const W = { noticeDays: 30, soonDays: 7 };
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

describe("expiry state", () => {
  it("is valid outside the notice window, expiring inside it, expired once passed", () => {
    expect(deriveExpiryState(at(31), W, NOW)).toEqual({ state: "valid", daysLeft: 31 });
    expect(deriveExpiryState(at(30), W, NOW)).toMatchObject({ state: "expiring", daysLeft: 30 });
    expect(deriveExpiryState(at(0.5), W, NOW)).toMatchObject({ state: "expiring", daysLeft: 0 });
    expect(deriveExpiryState(at(0), W, NOW)).toMatchObject({ state: "expired" });
    expect(deriveExpiryState(at(-2.5), W, NOW)).toEqual({ state: "expired", daysLeft: -3 });
  });

  it("uses the window it is given", () => {
    expect(deriveExpiryState(at(50), { noticeDays: 60, soonDays: 7 }, NOW).state).toBe("expiring");
    expect(deriveExpiryState(at(50), W, NOW).state).toBe("valid");
  });

  it("insideSoon holds from soonDays on, and after expiry", () => {
    expect(insideSoon(at(8), W, NOW)).toBe(false);
    expect(insideSoon(at(7), W, NOW)).toBe(true);
    expect(insideSoon(at(-1), W, NOW)).toBe(true);
  });
});

describe("tunnel state", () => {
  const min = (m: number) => new Date(NOW.getTime() - m * 60_000);
  it("is up when online, down when last seen longer ago than the limit", () => {
    expect(deriveTunnelState({ online: true, lastSeen: min(500) }, 30, NOW)).toBe("up");
    expect(deriveTunnelState({ online: false, lastSeen: min(45) }, 30, NOW)).toBe("down");
    expect(deriveTunnelState({ online: false, lastSeen: min(10) }, 30, NOW)).toBe("up");
  });
  it("shows nothing, not a guess, for an offline tunnel never seen", () => {
    expect(deriveTunnelState({ online: false, lastSeen: null }, 30, NOW)).toBe("silent");
  });
});

describe("windows", () => {
  it("layers the defaults, the file and the app, field by field", () => {
    const l = layerWindows(
      { domain: { noticeDays: 90 } },
      { domain: { soonDays: 14 }, certificate: { noticeDays: 45 } },
    );
    expect(l.effective.domain).toEqual({ noticeDays: 90, soonDays: 14 });
    expect(l.effective.certificate).toEqual({ noticeDays: 45, soonDays: 7 });
    expect(l.effective["vpn-key"]).toEqual({ noticeDays: 30, soonDays: 7 });
    expect(l.baseline.domain).toEqual({ noticeDays: 90, soonDays: 7 });
    expect(l.sources.domain).toEqual({ noticeDays: "file", soonDays: "app" });
    expect(l.sources.certificate).toEqual({ noticeDays: "app", soonDays: "default" });
    expect(l.sources["vpn-key"]).toEqual({ noticeDays: "default", soonDays: "default" });
  });

  it("names a kind whose soon window is wider than its notice window", () => {
    const l = layerWindows({}, { domain: { noticeDays: 5 } });
    expect(windowProblems(l.effective)).toEqual([
      "domain: soonDays must not be more than noticeDays",
    ]);
    expect(windowProblems(layerWindows({}, {}).effective)).toEqual([]);
  });
});
