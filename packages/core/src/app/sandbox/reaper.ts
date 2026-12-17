// The sandbox reaper's clock (spec 181 D6): every 5 minutes it closes sandboxes idle past their
// limit and anything the adapter lists that the app no longer tracks. Start-up runs it once. The
// server's 30 second ticker calls `tick`; `tick` runs the reap only when its own interval passed.
import type { SandboxService } from "./service.js";

export const SANDBOX_REAP_EVERY_MS = 5 * 60_000;

export interface SandboxReaper {
  /** Runs the reap now when it never ran or the interval passed; otherwise does nothing. */
  tick(): Promise<void>;
  /** Runs the reap now (start-up). */
  runNow(): Promise<void>;
}

export const createSandboxReaper = (o: {
  readonly service: Pick<SandboxService, "reap">;
  readonly clock: () => Date;
  readonly everyMs?: number;
}): SandboxReaper => {
  const every = o.everyMs ?? SANDBOX_REAP_EVERY_MS;
  let last: number | null = null;
  let running = false;
  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    last = o.clock().getTime();
    try {
      await o.service.reap();
    } finally {
      running = false;
    }
  };
  return {
    runNow: run,
    async tick() {
      if (last !== null && o.clock().getTime() - last < every) return;
      await run();
    },
  };
};
