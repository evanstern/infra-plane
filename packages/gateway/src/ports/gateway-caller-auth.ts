// Gateway caller-auth port (ADR-0070, spec 077 D1): answers "who is this caller, and which upstreams
// may it reach". It takes the raw `Authorization` header, so an adapter that checks OIDC access
// tokens fits later without a change to this port. The first adapter checks agent keys
// (`createAgentKeyCallerAuth`, in the app layer: it wraps the agent-key service, which the gateway never sees). An adapter never puts a credential in a result.

/** A caller the gateway accepted. */
export interface GatewayCaller {
  /** Stable id; becomes the audit actor's key id for an agent key. */
  readonly id: string;
  /** A display name for audit entries and logs. */
  readonly name: string;
  /** Upstream names the caller may reach, or `*`. Empty means none (closed by default). */
  readonly upstreams: readonly string[];
  /** How the caller proved itself; absent: an agent key (spec 180). */
  readonly via?: "agent-key" | "oauth";
  /**
   * The operator the caller acts for (spec 180 D3): an agent key's owning operator, an OAuth
   * caller's `sub`. Delegation uses it as the subject; absent: the call has no operator to act for.
   */
  readonly subject?: string;
}

/** What the relay tells an adapter about the endpoint the credential is presented to. */
export interface GatewayAuthContext {
  /** The endpoint's canonical resource URL, which an OAuth token's audience may name (RFC 9728). */
  readonly resource?: string;
}

export type GatewayAuthResult =
  | { readonly ok: true; readonly caller: GatewayCaller }
  /** `missing`: no credential was presented. `invalid`: it was presented and refused. */
  | { readonly ok: false; readonly reason: "missing" | "invalid" };

export interface GatewayCallerAuthPort {
  /** Short adapter name, for logs: `agent-keys`. */
  readonly kind: string;
  authenticate(
    authorization: string | undefined,
    context?: GatewayAuthContext,
  ): Promise<GatewayAuthResult>;
}

/** True when the caller's list reaches `upstream` (a name, or `*`). */
export const callerReaches = (caller: GatewayCaller, upstream: string): boolean =>
  caller.upstreams.includes("*") || caller.upstreams.includes(upstream);
