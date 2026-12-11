// The run follower (spec 052 D5): calls the run service's `poll` on an interval while the process
// runs. Time is injected, so a test drives `tick()` by hand and never waits on a real timer.
import type { AgentRunService } from "./runs.js";

export interface FollowerTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface RunFollower {
  /** One pass over the live runs; skipped (returns 0) while a previous pass is still running. */
  tick(): Promise<number>;
  start(): void;
  stop(): void;
}

export interface RunFollowerOptions {
  readonly runs: Pick<AgentRunService, "poll">;
  readonly intervalMs: number;
  /** Defaults to the global timers (unref'd where the runtime supports it). */
  readonly timers?: FollowerTimers;
  /** Called when a pass throws; the follower keeps going. */
  readonly onError?: (err: unknown) => void;
}

const globalTimers: FollowerTimers = {
  setInterval: (fn, ms) => {
    const h = setInterval(fn, ms);
    h.unref?.();
    return h;
  },
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

export const createRunFollower = (opts: RunFollowerOptions): RunFollower => {
  const timers = opts.timers ?? globalTimers;
  let handle: unknown = null;
  let running = false;

  const tick = async (): Promise<number> => {
    if (running) return 0;
    running = true;
    try {
      return await opts.runs.poll();
    } catch (err) {
      opts.onError?.(err);
      return 0;
    } finally {
      running = false;
    }
  };

  return {
    tick,
    start() {
      if (handle !== null) return;
      handle = timers.setInterval(() => void tick(), opts.intervalMs);
    },
    stop() {
      if (handle === null) return;
      timers.clearInterval(handle);
      handle = null;
    },
  };
};
