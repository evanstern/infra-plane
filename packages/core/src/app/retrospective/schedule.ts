// The retrospective's own clock (spec 177 D2): IP_RETRO_SCHEDULE, read as a daily or weekly time
// of day in the deployment's time zone. The scheduler service creates schedules only for an
// operator or an agent key, so the default weekly run cannot be a seeded schedule record; this
// tick is driven by the same 30 second ticker and runs the same runner the job kind and "Run now"
// use. A slot missed while the app was down is not caught up (the same rule as a resumed schedule).
import type { Actor } from "../../domain/audit.js";
import { nextRunAt } from "../scheduler/cadence.js";
import type { RetroConfig } from "./config.js";
import type { RetroRunner } from "./runner.js";

export interface RetroTickOptions {
  readonly runner: Pick<RetroRunner, "run">;
  readonly config: Pick<RetroConfig, "miners" | "schedule">;
  readonly timeZone: string;
  readonly clock: () => Date;
}

export const SYSTEM_ACTOR: Actor = { kind: "system" };

export const createRetroTick = (opts: RetroTickOptions): { tick(): Promise<void> } => {
  let next: Date | null = null;
  return {
    async tick() {
      if (opts.config.miners.length === 0) return;
      const now = opts.clock();
      if (next === null) {
        next = nextRunAt(opts.config.schedule, now, opts.timeZone);
        return;
      }
      if (now < next) return;
      next = nextRunAt(opts.config.schedule, now, opts.timeZone);
      await opts.runner.run(SYSTEM_ACTOR, "schedule");
    },
  };
};
