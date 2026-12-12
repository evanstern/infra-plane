// TASK-38 T001: cadence math (every, daily, weekly) in an IANA zone, including a DST transition.
import { describe, expect, it } from "vitest";
import {
  cadenceSchema,
  describeCadence,
  isValidTimeZone,
  MIN_INTERVAL_MINUTES,
  nextRunAt,
} from "../src/app/scheduler/cadence.js";

const at = (iso: string) => new Date(iso);

describe("nextRunAt: every N", () => {
  it("adds minutes, hours and days to the reference time", () => {
    const after = at("2026-03-10T10:00:00Z");
    expect(nextRunAt({ kind: "every", n: 15, unit: "minutes" }, after, "UTC")).toEqual(
      at("2026-03-10T10:15:00Z"),
    );
    expect(nextRunAt({ kind: "every", n: 6, unit: "hours" }, after, "UTC")).toEqual(
      at("2026-03-10T16:00:00Z"),
    );
    expect(nextRunAt({ kind: "every", n: 2, unit: "days" }, after, "UTC")).toEqual(
      at("2026-03-12T10:00:00Z"),
    );
  });
});

describe("cadenceSchema", () => {
  it("has a 5 minute minimum", () => {
    expect(MIN_INTERVAL_MINUTES).toBe(5);
    expect(cadenceSchema.safeParse({ kind: "every", n: 4, unit: "minutes" }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: "every", n: 5, unit: "minutes" }).success).toBe(true);
    expect(cadenceSchema.safeParse({ kind: "every", n: 1, unit: "hours" }).success).toBe(true);
  });

  it("refuses a non-integer, zero or negative count", () => {
    for (const n of [0, -1, 1.5]) {
      expect(cadenceSchema.safeParse({ kind: "every", n, unit: "hours" }).success).toBe(false);
    }
  });

  it("checks the time of day and the weekday", () => {
    expect(cadenceSchema.safeParse({ kind: "daily", at: "24:00" }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: "daily", at: "9:00" }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: "daily", at: "09:60" }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: "daily", at: "23:59" }).success).toBe(true);
    expect(cadenceSchema.safeParse({ kind: "weekly", day: "funday", at: "09:00" }).success).toBe(
      false,
    );
    expect(cadenceSchema.safeParse({ kind: "weekly", day: "mon", at: "09:00" }).success).toBe(true);
  });
});

describe("nextRunAt: daily", () => {
  it("runs later today when the time has not passed, else tomorrow (UTC)", () => {
    const cad = { kind: "daily", at: "03:30" } as const;
    expect(nextRunAt(cad, at("2026-03-10T01:00:00Z"), "UTC")).toEqual(at("2026-03-10T03:30:00Z"));
    expect(nextRunAt(cad, at("2026-03-10T03:30:00Z"), "UTC")).toEqual(at("2026-03-11T03:30:00Z"));
    expect(nextRunAt(cad, at("2026-03-10T09:00:00Z"), "UTC")).toEqual(at("2026-03-11T03:30:00Z"));
  });

  it("reads the time of day in a non-UTC zone", () => {
    const cad = { kind: "daily", at: "09:00" } as const;
    // Asia/Tokyo is UTC+9 all year: 09:00 there is 00:00Z.
    expect(nextRunAt(cad, at("2026-03-10T10:00:00Z"), "Asia/Tokyo")).toEqual(
      at("2026-03-11T00:00:00Z"),
    );
    // America/New_York is UTC-5 before the March 2026 transition: 09:00 is 14:00Z.
    expect(nextRunAt(cad, at("2026-02-10T10:00:00Z"), "America/New_York")).toEqual(
      at("2026-02-10T14:00:00Z"),
    );
  });

  it("keeps the wall-clock time across the spring-forward transition", () => {
    // New York springs forward on 2026-03-08 at 02:00. 09:00 local is 14:00Z before, 13:00Z after.
    const cad = { kind: "daily", at: "09:00" } as const;
    expect(nextRunAt(cad, at("2026-03-07T15:00:00Z"), "America/New_York")).toEqual(
      at("2026-03-08T13:00:00Z"),
    );
    expect(nextRunAt(cad, at("2026-03-06T15:00:00Z"), "America/New_York")).toEqual(
      at("2026-03-07T14:00:00Z"),
    );
  });

  it("moves a time inside the skipped hour forward, and runs once in a repeated hour", () => {
    const gap = { kind: "daily", at: "02:30" } as const;
    // 02:30 does not exist on 2026-03-08 in New York; it runs at 03:30 local (07:30Z).
    expect(nextRunAt(gap, at("2026-03-08T00:00:00Z"), "America/New_York")).toEqual(
      at("2026-03-08T07:30:00Z"),
    );
    // 01:30 happens twice on 2026-11-01; the first one (05:30Z) wins, and the day after is one run.
    const twice = { kind: "daily", at: "01:30" } as const;
    expect(nextRunAt(twice, at("2026-11-01T00:00:00Z"), "America/New_York")).toEqual(
      at("2026-11-01T05:30:00Z"),
    );
    expect(nextRunAt(twice, at("2026-11-01T05:30:00Z"), "America/New_York")).toEqual(
      at("2026-11-02T06:30:00Z"),
    );
  });
});

describe("nextRunAt: weekly", () => {
  it("finds the next matching weekday", () => {
    // 2026-03-10 is a Tuesday.
    const cad = { kind: "weekly", day: "fri", at: "18:00" } as const;
    expect(nextRunAt(cad, at("2026-03-10T12:00:00Z"), "UTC")).toEqual(at("2026-03-13T18:00:00Z"));
  });

  it("runs the same weekday next week once today's time has passed", () => {
    const cad = { kind: "weekly", day: "tue", at: "08:00" } as const;
    expect(nextRunAt(cad, at("2026-03-10T12:00:00Z"), "UTC")).toEqual(at("2026-03-17T08:00:00Z"));
    expect(nextRunAt(cad, at("2026-03-10T07:00:00Z"), "UTC")).toEqual(at("2026-03-10T08:00:00Z"));
  });

  it("uses the weekday in the zone, not in UTC", () => {
    // 2026-03-10T20:00Z is already Wednesday 05:00 in Tokyo.
    const cad = { kind: "weekly", day: "wed", at: "09:00" } as const;
    expect(nextRunAt(cad, at("2026-03-10T20:00:00Z"), "Asia/Tokyo")).toEqual(
      at("2026-03-11T00:00:00Z"),
    );
  });

  it("crosses the spring-forward week at the same local time", () => {
    const cad = { kind: "weekly", day: "mon", at: "09:00" } as const;
    // Mon 2026-03-02 09:00 EST = 14:00Z; Mon 2026-03-09 09:00 EDT = 13:00Z.
    expect(nextRunAt(cad, at("2026-03-02T14:00:00Z"), "America/New_York")).toEqual(
      at("2026-03-09T13:00:00Z"),
    );
  });
});

describe("time zones and words", () => {
  it("validates IANA names", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Europe/Berlin")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });

  it("describes a cadence in words", () => {
    expect(describeCadence({ kind: "every", n: 15, unit: "minutes" })).toBe("Every 15 minutes");
    expect(describeCadence({ kind: "every", n: 1, unit: "hours" })).toBe("Every hour");
    expect(describeCadence({ kind: "every", n: 1, unit: "days" })).toBe("Every day");
    expect(describeCadence({ kind: "daily", at: "03:30" })).toBe("Daily at 03:30");
    expect(describeCadence({ kind: "weekly", day: "mon", at: "09:00" })).toBe(
      "Weekly on Monday at 09:00",
    );
  });
});
