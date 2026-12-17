// The delegation broker (spec 180 D3, D9): the one place the relay asks for a delegated token. It
// picks the adapter an upstream names, caches tokens per (subject, actor, audience, scopes) until
// 30 s before expiry (in memory only, never persisted), shares one in-flight exchange between
// concurrent calls, and turns every failure into `delegation.unavailable` or `delegation.refused`.
// It never falls back to anything: no adapter, no subject or a failed exchange is a refusal.
import type { DelegationAdapterName, UpstreamDelegation } from "@infra-plane/contracts";
import {
  DELEGATION_TTL_DEFAULT_SECONDS,
  DELEGATION_TTL_MAX_SECONDS,
  DELEGATION_TTL_MIN_SECONDS,
} from "@infra-plane/contracts";
import { GatewayError, isGatewayError } from "./errors.js";
import type {
  DelegatedToken,
  DelegationActor,
  DelegationPort,
  DelegationRequest,
} from "./ports/delegation.js";

/** Who a call acts for and through. */
export interface DelegationCaller {
  /** The operator the call is made for; absent: there is none to act for. */
  readonly subject: string | undefined;
  readonly actor: DelegationActor;
}

export interface IssuedDelegation extends DelegatedToken {
  readonly adapter: DelegationAdapterName;
  readonly audience: string;
}

export interface DelegationBroker {
  /** The adapters this broker was built with. */
  readonly adapters: readonly DelegationAdapterName[];
  /** True when the upstream's adapter is available (a start-up check). */
  has(adapter: DelegationAdapterName): boolean;
  /** The public keys of every adapter that signs its own tokens; empty when none does. */
  publicKeys(): Promise<{ keys: Record<string, unknown>[] }>;
  /** Throws `GatewayError` (`delegation.unavailable` or `delegation.refused`). */
  tokenFor(delegation: UpstreamDelegation, caller: DelegationCaller): Promise<IssuedDelegation>;
}

export interface DelegationBrokerOptions {
  readonly ports: readonly DelegationPort[];
  readonly clock: () => Date;
  /** A cached token is dropped this long before it expires. Default 30 s. */
  readonly refreshBeforeSeconds?: number;
}

const MAX_CACHED = 1000;

export const createDelegationBroker = (opts: DelegationBrokerOptions): DelegationBroker => {
  const byName = new Map(opts.ports.map((p) => [p.adapter, p]));
  const margin = (opts.refreshBeforeSeconds ?? 30) * 1000;
  const cache = new Map<string, IssuedDelegation>();
  const inflight = new Map<string, Promise<IssuedDelegation>>();

  const keyOf = (d: UpstreamDelegation, subject: string, actor: DelegationActor): string =>
    JSON.stringify([
      d.adapter,
      subject,
      actor.kind,
      actor.id,
      d.audience,
      [...(d.scopes ?? [])].sort(),
    ]);

  const fresh = (t: IssuedDelegation): boolean =>
    Date.parse(t.expiresAt) - opts.clock().getTime() > margin;

  return {
    adapters: [...byName.keys()],
    has: (adapter) => byName.has(adapter),
    async publicKeys() {
      const keys: Record<string, unknown>[] = [];
      for (const p of opts.ports) {
        if (p.publicKeys) keys.push(...(await p.publicKeys()).keys);
      }
      return { keys };
    },
    async tokenFor(delegation, caller) {
      const port = byName.get(delegation.adapter);
      if (!port) {
        throw new GatewayError(
          "delegation.unavailable",
          `The ${delegation.adapter} delegation adapter is not set up.`,
        );
      }
      if (caller.subject === undefined || caller.subject === "") {
        throw new GatewayError(
          "delegation.unavailable",
          "This call has no operator to act for, so no delegated credential can be issued.",
        );
      }
      const key = keyOf(delegation, caller.subject, caller.actor);
      const hit = cache.get(key);
      if (hit) {
        if (fresh(hit)) return hit;
        cache.delete(key);
      }
      const pending = inflight.get(key);
      if (pending) return pending;
      const ttl = Math.min(
        DELEGATION_TTL_MAX_SECONDS,
        Math.max(
          DELEGATION_TTL_MIN_SECONDS,
          delegation.ttlSeconds ?? DELEGATION_TTL_DEFAULT_SECONDS,
        ),
      );
      const request: DelegationRequest = {
        subject: { kind: "operator", id: caller.subject },
        actor: caller.actor,
        audience: delegation.audience,
        scopes: delegation.scopes ?? [],
        ttlSeconds: ttl,
      };
      const run = (async (): Promise<IssuedDelegation> => {
        try {
          const t = await port.exchange(request);
          const issued: IssuedDelegation = {
            ...t,
            adapter: delegation.adapter,
            audience: delegation.audience,
          };
          if (Number.isNaN(Date.parse(issued.expiresAt))) {
            throw new GatewayError("delegation.unavailable", "The adapter returned no expiry.");
          }
          if (cache.size >= MAX_CACHED) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          cache.set(key, issued);
          return issued;
        } catch (err) {
          if (isGatewayError(err)) throw err;
          // The adapter's own message is not passed on: it could name a host or echo a value.
          throw new GatewayError(
            "delegation.unavailable",
            "A delegated credential could not be obtained.",
          );
        } finally {
          inflight.delete(key);
        }
      })();
      inflight.set(key, run);
      return run;
    },
  };
};
