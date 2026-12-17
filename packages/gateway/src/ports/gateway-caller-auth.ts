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
}

export type GatewayAuthResult =
  | { readonly ok: true; readonly caller: GatewayCaller }
  /** `missing`: no credential was presented. `invalid`: it was presented and refused. */
  | { readonly ok: false; readonly reason: "missing" | "invalid" };

export interface GatewayCallerAuthPort {
  /** Short adapter name, for logs: `agent-keys`. */
  readonly kind: string;
  authenticate(authorization: string | undefined): Promise<GatewayAuthResult>;
}

/** True when the caller's list reaches `upstream` (a name, or `*`). */
export const callerReaches = (caller: GatewayCaller, upstream: string): boolean =>
  caller.upstreams.includes("*") || caller.upstreams.includes(upstream);
