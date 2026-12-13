// The fake broker adapter (spec 115 D2, D9): mints an opaque random value per issue and tracks
// what is live, for tests and the demo. `valueOf` is for tests only: it lets a test grep an output
// for the value and prove the value never left the adapter.
import { randomBytes } from "node:crypto";
import type { CredentialKind } from "@infra-plane/contracts";
import {
  type CredentialBrokerPort,
  type CredentialRequest,
  createIssuedCredential,
  type IssuedCredential,
} from "../../ports/credential-broker.js";
import { PortError } from "../../ports/errors.js";

export interface FakeBrokerOptions {
  readonly kind: CredentialKind;
  readonly clock?: () => Date;
  /** Longest lifetime it will give, in seconds. Default 900. */
  readonly maxTtlSeconds?: number;
}

export interface FakeBroker extends CredentialBrokerPort {
  /** Every request it was asked to serve, in order. */
  readonly requests: readonly CredentialRequest[];
  /** Ids issued and not yet revoked. */
  live(): readonly string[];
  /** Ids revoked, in order. */
  revoked(): readonly string[];
  /** Tests only: the value of an issued id. */
  valueOf(id: string): string | undefined;
  /** While set, `issue` throws Unreachable. */
  failIssue: boolean;
  /** While set, `revoke` throws Unreachable. */
  failRevoke: boolean;
}

export const createFakeBroker = (opts: FakeBrokerOptions): FakeBroker => {
  const clock = opts.clock ?? (() => new Date());
  const maxTtl = opts.maxTtlSeconds ?? 900;
  const values = new Map<string, string>();
  const live = new Set<string>();
  const revoked: string[] = [];
  const requests: CredentialRequest[] = [];
  let n = 0;
  const broker: FakeBroker = {
    name: "fake",
    kind: opts.kind,
    requests,
    failIssue: false,
    failRevoke: false,
    capabilities: () => ({ mints: true, maxTtlSeconds: maxTtl }),
    live: () => [...live],
    revoked: () => [...revoked],
    valueOf: (id) => values.get(id),
    async issue(req: CredentialRequest, deadline: Date): Promise<IssuedCredential> {
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", "credential issue past its deadline");
      }
      if (broker.failIssue) throw new PortError("Unreachable", "the fake broker is down");
      requests.push(req);
      n += 1;
      const id = `fake-${opts.kind}-${n}`;
      const ttl = Math.max(1, Math.min(req.ttlSeconds, maxTtl));
      const value = `fake-${randomBytes(12).toString("hex")}`;
      values.set(id, value);
      live.add(id);
      return createIssuedCredential(
        { id, kind: opts.kind, expiresAt: new Date(clock().getTime() + ttl * 1000) },
        value,
      );
    },
    async revoke(id: string, deadline: Date): Promise<void> {
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", "credential revoke past its deadline");
      }
      if (broker.failRevoke) throw new PortError("Unreachable", "the fake broker is down");
      if (live.delete(id)) revoked.push(id);
    },
  };
  return broker;
};
