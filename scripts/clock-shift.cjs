"use strict";
// Clock-shift shim: surfaces tests that compare a pinned (injected) clock with real time.
//
// Load it with NODE_OPTIONS="--require ./scripts/clock-shift.cjs". A no-argument
// `new Date()` and `Date.now()` then return real time plus CLOCK_SHIFT_MS (default 2 hours).
// `new Date(x)`, `Date.UTC`, `Date.parse` and `instanceof Date` behave as before.
// A test that passes at +2 hours and +3 days does not depend on real time staying near a
// pinned instant. See docs/testing.md.

const RealDate = Date;
const parsed = Number(process.env.CLOCK_SHIFT_MS);
const SHIFT_MS =
  process.env.CLOCK_SHIFT_MS !== undefined &&
  process.env.CLOCK_SHIFT_MS !== "" &&
  Number.isFinite(parsed)
    ? parsed
    : 7_200_000;

if (!RealDate.__clockShifted) {
  class ShiftedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        super(RealDate.now() + SHIFT_MS);
      } else {
        super(...args);
      }
    }

    static now() {
      return RealDate.now() + SHIFT_MS;
    }
  }

  Object.defineProperty(ShiftedDate, "__clockShifted", { value: true });
  Object.defineProperty(ShiftedDate, "name", { value: "Date" });
  globalThis.Date = ShiftedDate;
}
