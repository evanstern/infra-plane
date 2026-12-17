// A copy of the app's `actorKeyOf` (spec 171 D4): the key the upstream registry writes as
// `updatedBy`, so a record written by the gateway reads the same as one written before the move.
import type { Actor } from "@infra-plane/contracts";

/** `operator:<issuer>|<subject>`, `agent:<keyId>`, `system` or `anonymous`. */
export const actorKeyOf = (actor: Actor): string => {
  switch (actor.kind) {
    case "operator":
      return `operator:${actor.issuer}|${actor.subject}`;
    case "agent":
      return `agent:${actor.keyId}`;
    default:
      return actor.kind;
  }
};
