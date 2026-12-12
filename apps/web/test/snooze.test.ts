// Spec 098: the snooze quick choices and picker time, at fixed clocks and zones.
import { describe, expect, it } from "vitest";
import { checkUntil } from "../app/lib/inbox";
import {
  instantOf,
  nextWeek,
  pickedUntil,
  quickChoices,
  safeZone,
  untilText,
} from "../app/lib/snooze";

const at = (iso: string) => new Date(iso).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

describe("quickChoices", () => {
  it("adds 1, 12 and 24 hours to the clock", () => {
    const now = at("2026-12-11T12:00:00Z");
    const q = quickChoices(now, "UTC");
    expect(q.map((c) => c.label)).toEqual(["1 hour", "12 hours", "24 hours", "Next week"]);
    expect(q.map((c) => c.until)).toEqual([
      "2026-12-11T13:00:00.000Z",
      "2026-12-12T00:00:00.000Z",
      "2026-12-12T12:00:00.000Z",
      "2026-12-14T09:00:00.000Z",
    ]);
  });
});

describe("nextWeek: the next Monday at 09:00 in the deployment zone", () => {
  it("is the coming Monday from a Friday, and from a Sunday", () => {
    expect(iso(nextWeek(at("2026-12-11T12:00:00Z"), "UTC"))).toBe("2026-12-14T09:00:00.000Z");
    expect(iso(nextWeek(at("2026-12-13T23:00:00Z"), "UTC"))).toBe("2026-12-14T09:00:00.000Z");
  });

  it("is a week away on a Monday, even before 09:00", () => {
    expect(iso(nextWeek(at("2026-12-14T06:00:00Z"), "UTC"))).toBe("2026-12-21T09:00:00.000Z");
  });

  it("crosses a month end and a year end", () => {
    expect(iso(nextWeek(at("2026-11-27T10:00:00Z"), "UTC"))).toBe("2026-11-30T09:00:00.000Z");
    expect(iso(nextWeek(at("2026-12-30T10:00:00Z"), "UTC"))).toBe("2027-01-04T09:00:00.000Z");
    expect(iso(nextWeek(at("2027-01-28T10:00:00Z"), "UTC"))).toBe("2027-02-01T09:00:00.000Z");
  });

  it("reads the day and the 09:00 in the zone, not in UTC", () => {
    // Sunday 23:30 UTC is already Monday 00:30 in Berlin, so next Monday is a week on.
    expect(iso(nextWeek(at("2026-12-13T23:30:00Z"), "Europe/Berlin"))).toBe(
      "2026-12-21T08:00:00.000Z",
    );
    // Friday evening in Los Angeles is Saturday in UTC; Monday 09:00 PST is 17:00 UTC.
    expect(iso(nextWeek(at("2026-12-12T03:00:00Z"), "America/Los_Angeles"))).toBe(
      "2026-12-14T17:00:00.000Z",
    );
  });

  it("follows the clock change: 09:00 on the Monday after the spring change", () => {
    // New York moves to daylight time on Sunday 14 March 2027; Monday 09:00 EDT is 13:00 UTC.
    expect(iso(nextWeek(at("2027-03-12T15:00:00Z"), "America/New_York"))).toBe(
      "2027-03-15T13:00:00.000Z",
    );
  });
});

describe("untilText and pickedUntil", () => {
  it("shows the end time as a wall time in the zone", () => {
    expect(untilText("2026-12-14T09:00:00.000Z", "UTC")).toBe("Until Mon 14 Dec, 09:00");
    expect(untilText("2026-12-14T08:00:00.000Z", "Europe/Berlin")).toBe("Until Mon 14 Dec, 09:00");
  });

  it("turns a picked day and time into an ISO time in the zone", () => {
    expect(pickedUntil(new Date(2026, 11, 16), "14:30", "UTC")).toBe("2026-12-16T14:30:00.000Z");
    expect(pickedUntil(new Date(2026, 11, 16), "14:30", "Europe/Berlin")).toBe(
      "2026-12-16T13:30:00.000Z",
    );
    expect(pickedUntil(new Date(2026, 11, 16), "", "UTC")).toBeNull();
  });

  it("moves a time the clock change skips forward", () => {
    expect(
      iso(instantOf({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, "America/New_York")),
    ).toBe("2027-03-14T07:30:00.000Z");
  });

  it("falls back to UTC for an unknown zone", () => {
    expect(safeZone("Not/AZone")).toBe("UTC");
    expect(safeZone("Europe/Berlin")).toBe("Europe/Berlin");
  });
});

describe("checkUntil on the one ISO value", () => {
  const now = at("2026-12-11T12:00:00Z");
  it("accepts a future time and returns it as ISO", () => {
    expect(checkUntil("2026-12-12T12:00:00.000Z", now)).toEqual({
      ok: true,
      value: "2026-12-12T12:00:00.000Z",
    });
  });
  it("refuses none, the past and more than 90 days", () => {
    expect(checkUntil("", now)).toMatchObject({ ok: false, error: "Choose when the snooze ends." });
    expect(checkUntil("2026-12-10T09:00:00.000Z", now)).toMatchObject({
      ok: false,
      error: "The end time must be in the future.",
    });
    expect(checkUntil("2027-06-10T09:00:00.000Z", now)).toMatchObject({ ok: false });
  });
});
