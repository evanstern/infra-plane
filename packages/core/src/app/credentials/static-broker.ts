// The static broker adapter (spec 115 D2): today's behaviour. It hands back the configured
// long-lived secret and revokes nothing. It is the default for every kind, and the gate does not
// pass its credential to an adapter (capabilities().mints is false): the adapter keeps using the
// secret it was configured with, so nothing changes on upgrade (SC1).
import type { CredentialKind } from "@infra-plane/contracts";
import {
  type CredentialBrokerPort,
  type CredentialRequest,
  createIssuedCredential,
  type IssuedCredential,
} from "../../ports/credential-broker.js";
import { PortError } from "../../ports/errors.js";

export interface StaticBrokerOptions {
  readonly kind: CredentialKind;
  /** Reads the configured secret. Called per issue and never stored by the broker. */
  readonly read: () => string | Promise<string>;
  readonly clock?: () => Date;
}

export const createStaticBroker = (opts: StaticBrokerOptions): CredentialBrokerPort => {
  const clock = opts.clock ?? (() => new Date());
  return {
    name: "static",
    kind: opts.kind,
    capabilities: () => ({ mints: false, maxTtlSeconds: null }),
    async issue(req: CredentialRequest, deadline: Date): Promise<IssuedCredential> {
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", "credential issue past its deadline");
      }
      let value: string;
      try {
        value = await opts.read();
      } catch {
        throw new PortError("Unreachable", `the configured ${opts.kind} secret cannot be read`);
      }
      return createIssuedCredential(
        {
          id: `static-${opts.kind}`,
          kind: opts.kind,
          expiresAt: new Date(clock().getTime() + req.ttlSeconds * 1000),
        },
        value,
      );
    },
    async revoke(): Promise<void> {
      // Nothing was minted, so there is nothing to end.
    },
  };
};
