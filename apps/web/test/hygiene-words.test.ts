// Spec 159: the Hygiene report in words.
import type { HygieneReportView, HygieneRow } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { hygieneNeeds, hygieneSentence, hygieneWords } from "../app/lib/hygiene-words";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const row = (over: Partial<HygieneRow> = {}): HygieneRow => ({
  entity: "vm:9001",
  name: "demo-web",
  state: "current",
  collectedAt: "2026-12-11T11:40:00Z",
  updates: { pending: 0, security: 0 },
  reboot: { required: false, reason: null },
  accounts: 3,
  keys: 1,
  lastAttempt: { at: "2026-12-11T11:40:00Z", error: null },
  ...over,
});
const SECURITY = row({
  state: "security",
  updates: { pending: 12, security: 3 },
  reboot: { required: true, reason: "new kernel" },
});
const REBOOT = row({
  entity: "vm:9002",
  name: "demo-db",
  state: "reboot",
  reboot: { required: true, reason: null },
});
const UPDATES = row({
  entity: "vm:9003",
  name: "demo-app",
  state: "updates",
  updates: { pending: 4, security: 0 },
});
const STALE = row({
  entity: "vm:9004",
  name: "demo-old",
  state: "unknown",
  collectedAt: null,
  updates: null,
  reboot: null,
  accounts: null,
  keys: null,
  lastAttempt: { at: "2026-12-11T11:00:00Z", error: "unreachable" },
});
const CURRENT = row({ entity: "vm:9005", name: "demo-ok" });
const report = (rows: HygieneRow[]): HygieneReportView => ({ configured: true, rows, keys: [] });

describe("hygieneWords", () => {
  it("names the security updates and the reboot, most urgent first", () => {
    expect(hygieneWords(SECURITY, NOW)).toBe(
      "3 security updates are waiting. A reboot is needed: new kernel.",
    );
    expect(hygieneWords(REBOOT, NOW)).toBe("A reboot is needed.");
  });
  it("says why a host could not be collected", () => {
    expect(hygieneWords(STALE, NOW)).toBe(
      "Not collected: the host could not be reached. Never collected.",
    );
    expect(hygieneWords(row({ state: "unknown", collectedAt: "2026-12-05T12:00:00Z" }), NOW)).toBe(
      "Last collected 6d 0h ago.",
    );
  });
  it("says plain updates in words without calling them urgent", () => {
    expect(hygieneWords(UPDATES, NOW)).toBe("4 updates are waiting.");
    expect(hygieneWords(CURRENT, NOW)).toBe("");
  });
});

describe("hygieneNeeds", () => {
  it("holds security, reboot and uncollected hosts, not plain updates", () => {
    expect(
      hygieneNeeds(report([SECURITY, REBOOT, UPDATES, STALE, CURRENT]).rows).map((r) => r.name),
    ).toEqual(["demo-web", "demo-db", "demo-old"]);
  });
});

describe("hygieneSentence", () => {
  it("counts the hosts that are tidy", () => {
    const rows = [SECURITY, REBOOT, UPDATES, STALE, CURRENT];
    expect(hygieneSentence(rows, 3)).toBe("1 of 5 hosts are tidy. 3 need you.");
    expect(hygieneSentence([], 0)).toBe("No hosts yet.");
  });
});
