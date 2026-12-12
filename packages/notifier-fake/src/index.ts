// In-memory notifier (ADR-0030): serves the contract suite, the tests of the layers above and the
// demo stack. Records what it was asked to send; control methods fail or slow it out of band.
import {
  type Notification,
  type NotifierCapabilities,
  type NotifierPort,
  PortError,
  type PortErrorCode,
} from "@infra-plane/core";

export interface FakeNotifierOptions {
  /** The notifier name from configuration. */
  readonly name: string;
  readonly kind?: string;
  readonly capabilities?: NotifierCapabilities;
  /** Clock the deadline is compared with and `at` is stamped from. Default: wall time. */
  readonly clock?: () => Date;
}

export interface SentNotification {
  readonly notification: Notification;
  readonly deadline: Date;
  readonly providerId: string;
  readonly at: Date;
}

type FailCode = Extract<PortErrorCode, "Unreachable" | "Forbidden" | "Invalid">;

export interface FakeNotifier extends NotifierPort {
  /** Successful sends, oldest first. */
  readonly sent: readonly SentNotification[];
  /** Every call to `send`, failed or not. */
  readonly attempts: number;
  /** While set, every send throws this code. `null` clears it. */
  failWith(code: FailCode | null): void;
  /** The next `count` sends (default 1) throw this code. */
  failNext(code: FailCode, count?: number): void;
  /** Each send takes this long; past the deadline it throws Unreachable instead. */
  setDelay(ms: number): void;
  reset(): void;
}

const FAIL_TEXT: Record<FailCode, string> = {
  Unreachable: "notifier unreachable",
  Forbidden: "notifier refused the credential",
  Invalid: "notifier refused the request",
};

export const createFakeNotifier = (opts: FakeNotifierOptions): FakeNotifier => {
  const clock = opts.clock ?? (() => new Date());
  const caps: NotifierCapabilities = opts.capabilities ?? {
    actions: false,
    priority: true,
    markdown: true,
  };
  const sent: SentNotification[] = [];
  let attempts = 0;
  let failing: FailCode | null = null;
  let pending: { code: FailCode; left: number } | null = null;
  let delayMs = 0;

  return {
    name: opts.name,
    kind: opts.kind ?? "fake",
    capabilities: () => ({ ...caps }),
    get sent() {
      return sent;
    },
    get attempts() {
      return attempts;
    },
    failWith(code) {
      failing = code;
    },
    failNext(code, count = 1) {
      pending = { code, left: count };
    },
    setDelay(ms) {
      delayMs = ms;
    },
    reset() {
      sent.length = 0;
      attempts = 0;
      failing = null;
      pending = null;
      delayMs = 0;
    },
    async send(n, deadline) {
      attempts += 1;
      const remaining = deadline.getTime() - clock().getTime();
      if (remaining <= 0) {
        throw new PortError("Unreachable", `${opts.name} send past its deadline`);
      }
      if (delayMs > 0) {
        const wait = Math.min(delayMs, remaining);
        await new Promise((r) => setTimeout(r, wait));
        if (delayMs >= remaining) {
          throw new PortError("Unreachable", `${opts.name} timed out`);
        }
      }
      if (pending && pending.left > 0) {
        const code = pending.code;
        pending.left -= 1;
        throw new PortError(code, `${opts.name}: ${FAIL_TEXT[code]}`);
      }
      if (failing) throw new PortError(failing, `${opts.name}: ${FAIL_TEXT[failing]}`);
      const providerId = `fake-${sent.length + 1}`;
      sent.push({ notification: n, deadline, providerId, at: clock() });
      return { providerId };
    },
  };
};
