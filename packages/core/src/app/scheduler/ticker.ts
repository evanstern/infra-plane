// The in-process ticker (spec 047 D1): wakes every 30 seconds and asks the service to run what is
// due. The timer is injected so tests drive time; the service's compare-and-set claim makes
// overlapping ticks, and several processes, safe.
import type { SchedulerService } from "./service.js";

export const TICK_INTERVAL_MS = 30_000;

export interface TickerTimer {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface TickerOptions {
  readonly service: Pick<SchedulerService, "tick">;
  readonly intervalMs?: number;
  readonly timer?: TickerTimer;
  /** Called when a tick throws; the ticker keeps going. */
  readonly onError?: (err: unknown) => void;
}

const realTimer: TickerTimer = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

/** Ticks once now (catch-up after a start), then on every interval. Returns stop(). */
export const startTicker = (opts: TickerOptions): (() => void) => {
  const timer = opts.timer ?? realTimer;
  let stopped = false;
  const run = (): void => {
    if (stopped) return;
    opts.service.tick().catch((err) => opts.onError?.(err));
  };
  const handle = timer.setInterval(run, opts.intervalMs ?? TICK_INTERVAL_MS);
  run();
  return () => {
    if (stopped) return;
    stopped = true;
    timer.clearInterval(handle);
  };
};
