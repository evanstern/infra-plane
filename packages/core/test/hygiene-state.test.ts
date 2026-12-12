// Spec 048 T003: hygiene state derivation. Worst of security > reboot > updates > current; unknown
// with no facts or facts older than three days; unsupported updates with an unknown reboot flag is
// unknown.
import { describe, expect, it } from "vitest";
import { deriveHygieneState } from "../src/app/hygiene/state.js";
import { factsOf } from "./support/stub-hosts.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(NOW.getTime() - ms);
const withUpdates = (pending: number, security: number) => ({
  pending,
  security,
  items: [],
  truncated: false,
});

describe("deriveHygieneState", () => {
  it("is up to date when nothing is pending and no reboot is needed", () => {
    expect(deriveHygieneState(factsOf("vm:9001", at(HOUR)), NOW)).toBe("current");
  });

  it("is updates pending when updates wait and none is a security update", () => {
    const f = factsOf("vm:9001", at(HOUR), { updates: withUpdates(4, 0) });
    expect(deriveHygieneState(f, NOW)).toBe("updates");
  });

  it("is reboot required when a reboot is needed", () => {
    const f = factsOf("vm:9001", at(HOUR), { reboot: { required: true, reason: "new kernel" } });
    expect(deriveHygieneState(f, NOW)).toBe("reboot");
  });

  it("is security when a security update is pending", () => {
    const f = factsOf("vm:9001", at(HOUR), { updates: withUpdates(4, 1) });
    expect(deriveHygieneState(f, NOW)).toBe("security");
  });

  it("shows the worst: security over reboot over updates over current", () => {
    const reboot = { required: true, reason: null };
    expect(
      deriveHygieneState(factsOf("vm:9001", at(HOUR), { updates: withUpdates(4, 2), reboot }), NOW),
    ).toBe("security");
    expect(
      deriveHygieneState(factsOf("vm:9001", at(HOUR), { updates: withUpdates(4, 0), reboot }), NOW),
    ).toBe("reboot");
    expect(
      deriveHygieneState(
        factsOf("vm:9001", at(HOUR), {
          updates: withUpdates(4, 0),
          reboot: { required: false, reason: null },
        }),
        NOW,
      ),
    ).toBe("updates");
  });

  it("is unknown with no facts", () => {
    expect(deriveHygieneState(null, NOW)).toBe("unknown");
  });

  it("is unknown when the facts are older than three days, and not before", () => {
    const old = factsOf("vm:9001", at(3 * DAY + 1000), { updates: withUpdates(4, 1) });
    expect(deriveHygieneState(old, NOW)).toBe("unknown");
    const fresh = factsOf("vm:9001", at(3 * DAY - 1000), { updates: withUpdates(4, 1) });
    expect(deriveHygieneState(fresh, NOW)).toBe("security");
  });

  it("is unknown when updates are not readable and the reboot flag is unknown", () => {
    const f = factsOf("vm:9001", at(HOUR), {
      packageManager: "unknown",
      updates: null,
      reboot: null,
    });
    expect(deriveHygieneState(f, NOW)).toBe("unknown");
  });

  it("still reports a reboot when updates are not readable but the reboot flag is known", () => {
    const f = factsOf("vm:9001", at(HOUR), {
      packageManager: "unknown",
      updates: null,
      reboot: { required: true, reason: null },
    });
    expect(deriveHygieneState(f, NOW)).toBe("reboot");
  });

  it("does not claim up to date when one of the two could not be read", () => {
    const noReboot = factsOf("vm:9001", at(HOUR), { reboot: null });
    expect(deriveHygieneState(noReboot, NOW)).toBe("unknown");
    const noUpdates = factsOf("vm:9001", at(HOUR), { updates: null });
    expect(deriveHygieneState(noUpdates, NOW)).toBe("unknown");
  });
});
