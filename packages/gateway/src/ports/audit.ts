// The gateway's audit port (spec 171 D4): the one call the relay makes on the audit chain. It is
// the subset of the app's `AuditService.record` the relay uses, declared here so the gateway never
// imports the app's audit code. The app's audit service satisfies it structurally. In stage 2 both
// roles write to the one chain through this port; a separate chain is TASK-215.
import type { Actor, AuditGuard } from "@infra-plane/contracts";

/** What the relay records for one message: never arguments or results, only a hash (spec 077 D7). */
export interface GatewayAuditEvent {
  readonly kind: "change";
  readonly actor: Actor;
  readonly surface: "gateway";
  readonly tool: string;
  readonly target: Readonly<Record<string, unknown>> | null;
  readonly args: unknown;
  readonly outcome: "allowed" | "succeeded" | "refused" | "failed" | "input_required";
  readonly reason: string | null;
  readonly planId?: string;
  /** The policy decision and the ids behind it (ADR-0133 decision 8); only when a policy decided. */
  readonly authz?: { readonly decision: "allow" | "deny"; readonly policyIds: string[] };
  /** What the guard said about the relayed result (spec 173 D6); only when a guard screened it. */
  readonly guard?: AuditGuard;
}

export interface GatewayAuditPort {
  /** Appends one entry. Throws when the chain cannot be written; the relay then answers 503. */
  record(event: GatewayAuditEvent): Promise<unknown>;
}
