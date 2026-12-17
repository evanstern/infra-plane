// Gateway delegation port (spec 180 D3, ADR-0135): turns "this operator, through this agent" into a
// short-lived credential for ONE upstream (an on-behalf-of token, RFC 8693). The relay asks it for
// an upstream whose config says `delegation` and sends the token in place of the upstream's
// configured header. An adapter throws `GatewayError` with `delegation.unavailable` (it could not
// get a token) or `delegation.refused` (the identity provider said no); neither message may carry
// a token, a secret or a key. The result's `tokenId` is what the audit chain records, never `token`.
import type { DelegationAdapterName } from "@infra-plane/contracts";

export interface DelegationSubject {
  readonly kind: "operator";
  /** The operator's stable id (the OIDC `sub`). */
  readonly id: string;
  /** The operator's own token when the caller already holds one; else the adapter finds it. */
  readonly token?: string;
}

export interface DelegationActor {
  readonly kind: "agent" | "operator";
  /** An agent key's id, or the operator's id. */
  readonly id: string;
}

export interface DelegationRequest {
  readonly subject: DelegationSubject;
  readonly actor: DelegationActor;
  /** The upstream's audience (`aud` of the issued token). */
  readonly audience: string;
  readonly scopes: readonly string[];
  /** Wanted lifetime; an adapter may issue a shorter one, never a longer one. */
  readonly ttlSeconds: number;
}

export interface DelegatedToken {
  /** The credential. Never logged, audited or put in an error. */
  readonly token: string;
  /** ISO time the token stops being valid. */
  readonly expiresAt: string;
  /** A stable id for the audit chain (`jti`); not derived from the token's secret part. */
  readonly tokenId: string;
}

export interface DelegationPort {
  readonly adapter: DelegationAdapterName;
  exchange(request: DelegationRequest): Promise<DelegatedToken>;
  /**
   * The public keys an upstream verifies this adapter's tokens with (a JWKS), for an adapter that
   * signs its own; the gateway serves them at `/.well-known/jwks.json`. Absent: nothing to publish.
   */
  publicKeys?(): Promise<{ readonly keys: readonly Record<string, unknown>[] }>;
}

/**
 * Where an adapter that needs the operator's own token (Keycloak's standard exchange) gets it:
 * a fresh `access_token` (standard mode: Keycloak's own) or `id_token` (jwt-grant mode: the existing
 * provider's) for the operator, or null when none can be had (never signed in, or the refresh
 * failed). The app wires it over the stored session (spec 180 D7).
 */
export interface SubjectTokenPort {
  subjectToken(operatorId: string, kind: "access_token" | "id_token"): Promise<string | null>;
}
