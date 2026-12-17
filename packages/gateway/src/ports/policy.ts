// Gateway policy port (ADR-0133 decision 5, spec 172 D6): the one question the gateway asks of the
// app's policy engine, so it never imports the authorization code. A pass-through tool is one of two
// actions, chosen by its offer: `ext.read` or `ext.change`, with the server and tool names as
// context. The app adapts its authorization service to this port; without a port, or under
// `IP_AUTHZ=legacy`, every tool the upstream's own policy lets through is allowed, as before.
import type { Actor } from "@infra-plane/contracts";

export type ExtAction = "ext.read" | "ext.change";

export interface GatewayPolicyContext {
  readonly server: string;
  readonly tool: string;
  /** The upstream is configured for delegation, so the call carries a delegated token (spec 180). */
  readonly delegated?: boolean;
}

export interface GatewayPolicyDecision {
  readonly allowed: boolean;
  /** Ids of the policies that decided; empty for a default decision. */
  readonly policyIds: readonly string[];
  /** The refusal text when not allowed. */
  readonly reason: string | null;
  /** Log-only policies that would have denied an allowed call (ADR-0133 decision 7). */
  readonly wouldDeny?: readonly string[];
  /** False when no policy engine is enforcing (legacy): the audit row carries no decision. */
  readonly enforcing: boolean;
}

export interface GatewayPolicyPort {
  decide(
    principal: Actor,
    action: ExtAction,
    context: GatewayPolicyContext,
  ): Promise<GatewayPolicyDecision>;
}
