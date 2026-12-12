// The delivery queue (spec 059, research R5): pushes go out in the background, up to 4 attempts
// with 5 s, 30 s and 2 min between them, each attempt on a 10 s deadline, and every attempt leaves
// a `notification` record with its outcome. An unreachable notifier never blocks intake: `enqueue`
// returns at once. Only an Unreachable answer is retried; Forbidden and Invalid will not change.
// The queue is memory: a restart drops pushes still waiting, which the next evaluation does not
// repeat (the group is already marked pushed); records of attempts made survive.
import type { NotificationReason } from "@infra-plane/contracts";
import { newId } from "../../domain/ids.js";
import { isPortError } from "../../ports/errors.js";
import type { Notification, NotifierPort } from "../../ports/notifier.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { NotificationRecord } from "./types.js";

export const DELIVERY_BACKOFF_MS: readonly number[] = [5_000, 30_000, 120_000];
export const DELIVERY_MAX_ATTEMPTS = 4;
export const DELIVERY_DEADLINE_MS = 10_000;

export interface DeliveryJob {
  readonly groupId: string;
  readonly notifier: string;
  readonly route: string;
  readonly reason: NotificationReason;
  readonly notification: Notification;
}

export interface DeliveryAttempt {
  readonly job: DeliveryJob;
  readonly attempt: number;
  readonly outcome: "sent" | "failed";
  readonly error: string | null;
}

export interface DeliveryQueue {
  /** Starts the first attempt and returns; never throws and never waits for the notifier. */
  enqueue(job: DeliveryJob): void;
  /** Resolves when no attempt is running. Retries still waiting on a timer are not awaited. */
  idle(): Promise<void>;
  /** Retries waiting on a timer. */
  waiting(): number;
  /** Cancels every waiting retry. */
  stop(): void;
}

export interface DeliveryQueueOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly notifiers: ReadonlyMap<string, NotifierPort>;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  readonly backoffMs?: readonly number[];
  readonly maxAttempts?: number;
  readonly deadlineMs?: number;
  /** Called after each attempt's record is written; for a service that wants the outcome. */
  readonly onAttempt?: (a: DeliveryAttempt) => void;
}

export const createDeliveryQueue = (opts: DeliveryQueueOptions): DeliveryQueue => {
  const backoff = opts.backoffMs ?? DELIVERY_BACKOFF_MS;
  const maxAttempts = opts.maxAttempts ?? DELIVERY_MAX_ATTEMPTS;
  const deadlineMs = opts.deadlineMs ?? DELIVERY_DEADLINE_MS;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const running = new Set<Promise<void>>();
  const timers = new Set<unknown>();

  const record = async (
    job: DeliveryJob,
    attempt: number,
    outcome: "sent" | "failed",
    error: string | null,
  ): Promise<void> => {
    const at = opts.clock();
    const rec: NotificationRecord = {
      id: newId("notification"),
      version: 1,
      createdAt: at,
      groupId: job.groupId,
      notifier: job.notifier,
      route: job.route,
      attempt,
      reason: job.reason,
      outcome,
      error,
      at: at.toISOString(),
    };
    try {
      await opts.store.put("notification", rec);
    } catch {
      // An audit-free record that cannot be written must not stop the retry loop.
    }
  };

  const run = async (job: DeliveryJob, attempt: number): Promise<void> => {
    const port = opts.notifiers.get(job.notifier);
    let outcome: "sent" | "failed" = "sent";
    let error: string | null = null;
    let retry = false;
    if (!port) {
      outcome = "failed";
      error = "Invalid";
    } else {
      try {
        await port.send(job.notification, new Date(opts.clock().getTime() + deadlineMs));
      } catch (e) {
        outcome = "failed";
        error = isPortError(e) ? e.code : "Unreachable";
        retry = error === "Unreachable";
        // The record carries the code only: a message could name a credential.
      }
    }
    await record(job, attempt, outcome, error);
    opts.onAttempt?.({ job, attempt, outcome, error });
    if (outcome === "failed" && retry && attempt < maxAttempts) {
      const wait = backoff[Math.min(attempt - 1, backoff.length - 1)] ?? 0;
      const handle = setTimer(() => {
        timers.delete(handle);
        start(job, attempt + 1);
      }, wait);
      timers.add(handle);
    }
  };

  const start = (job: DeliveryJob, attempt: number): void => {
    const p: Promise<void> = run(job, attempt)
      .catch(() => undefined)
      .finally(() => {
        running.delete(p);
      });
    running.add(p);
  };

  return {
    enqueue: (job) => start(job, 1),
    async idle() {
      while (running.size > 0) await Promise.all([...running]);
    },
    waiting: () => timers.size,
    stop() {
      for (const h of timers) clearTimer(h);
      timers.clear();
    },
  };
};
