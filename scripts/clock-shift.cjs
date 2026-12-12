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
  // A Proxy over the real Date keeps one prototype, so values made by structuredClone,
  // JSON revivers or native code are still `instanceof Date`.
  const ShiftedDate = new Proxy(RealDate, {
    construct(target, args, newTarget) {
      const made = args.length === 0 ? [RealDate.now() + SHIFT_MS] : args;
      return Reflect.construct(target, made, newTarget === ShiftedDate ? target : newTarget);
    },
    apply() {
      return new RealDate(RealDate.now() + SHIFT_MS).toString();
    },
    get(target, prop, receiver) {
      if (prop === "now") return () => RealDate.now() + SHIFT_MS;
      if (prop === "__clockShifted") return true;
      return Reflect.get(target, prop, receiver);
    },
  });
  Object.defineProperty(RealDate.prototype, "constructor", {
    value: ShiftedDate,
    writable: true,
    configurable: true,
  });
  globalThis.Date = ShiftedDate;
}
