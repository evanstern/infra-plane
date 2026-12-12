// TASK-38 T003/T004: the ticker ticks once at start, then on each interval, and stops.
import { describe, expect, it } from "vitest";
import { startTicker, TICK_INTERVAL_MS, type TickerTimer } from "../src/app/scheduler/ticker.js";

const fakeTimer = () => {
  let fn: (() => void) | null = null;
  let ms = 0;
  const timer: TickerTimer = {
    setInterval: (f, m) => {
      fn = f;
      ms = m;
      return "h";
    },
    clearInterval: () => {
      fn = null;
    },
  };
  return { timer, fire: () => fn?.(), active: () => fn !== null, ms: () => ms };
};

describe("startTicker", () => {
  it("ticks at start and on every interval, every 30 seconds by default", async () => {
    const t = fakeTimer();
    let n = 0;
    const stop = startTicker({ service: { tick: async () => (n++, []) }, timer: t.timer });
    expect(TICK_INTERVAL_MS).toBe(30_000);
    expect(t.ms()).toBe(30_000);
    expect(n).toBe(1);
    t.fire();
    t.fire();
    expect(n).toBe(3);
    stop();
    expect(t.active()).toBe(false);
    stop();
  });

  it("keeps going after a failed tick and reports it", async () => {
    const t = fakeTimer();
    const errors: unknown[] = [];
    let n = 0;
    startTicker({
      service: {
        tick: async () => {
          n++;
          throw new Error("store down");
        },
      },
      timer: t.timer,
      intervalMs: 1000,
      onError: (e) => errors.push(e),
    });
    t.fire();
    await new Promise((r) => setTimeout(r, 0));
    expect(n).toBe(2);
    expect(errors).toHaveLength(2);
  });
});
