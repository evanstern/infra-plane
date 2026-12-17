// The `fake` delegation adapter (spec 180 D8): deterministic tokens, a record of the calls, and a
// way to make the next exchanges fail. For tests and the demo; refused when NODE_ENV=production.
import { GatewayError } from "./errors.js";
import type { DelegatedToken, DelegationPort, DelegationRequest } from "./ports/delegation.js";

export interface FakeDelegation extends DelegationPort {
  /** Every exchange asked for, oldest first (never holds a token). */
  readonly calls: readonly DelegationRequest[];
  /** Makes the next `count` exchanges fail with this code (default: until `heal`). */
  failWith(code: "delegation.unavailable" | "delegation.refused", count?: number): void;
  heal(): void;
}

export interface FakeDelegationOptions {
  readonly clock?: () => Date;
}

/** The token the fake issues for a request; tests assert on it. */
export const fakeDelegatedToken = (r: DelegationRequest, serial: number): string =>
  `fake.${r.subject.id}.${r.actor.kind}-${r.actor.id}.${r.audience}.${serial}`;

export const createFakeDelegation = (opts: FakeDelegationOptions = {}): FakeDelegation => {
  const clock = opts.clock ?? (() => new Date());
  const calls: DelegationRequest[] = [];
  let serial = 0;
  let failing: { code: "delegation.unavailable" | "delegation.refused"; left: number } | null =
    null;
  return {
    adapter: "fake",
    get calls() {
      return calls;
    },
    failWith(code, count = Number.POSITIVE_INFINITY) {
      failing = { code, left: count };
    },
    heal() {
      failing = null;
    },
    async exchange(request): Promise<DelegatedToken> {
      calls.push(request);
      if (failing && failing.left > 0) {
        failing.left -= 1;
        throw new GatewayError(
          failing.code,
          failing.code === "delegation.refused"
            ? "The fake identity provider refused."
            : "The fake identity provider is unavailable.",
        );
      }
      serial += 1;
      return {
        token: fakeDelegatedToken(request, serial),
        tokenId: `fake-${serial}`,
        expiresAt: new Date(clock().getTime() + request.ttlSeconds * 1000).toISOString(),
      };
    },
  };
};
