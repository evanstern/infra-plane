// Secret-source port (spec 057): which secrets a stack references and which a manager holds, as
// names, folders and times only. The port has no operation that can return a value, and every
// object it returns is a strict schema without a value field. Read-only.
// Adapters throw only PortError with codes Unreachable | Forbidden | Invalid | Unsupported, and
// never put a credential or a value in a message.
import type { SecretMeta, SecretRef, SecretSourceIssue } from "@infra-plane/contracts";

export type { SecretMeta, SecretRef, SecretSourceIssue };

/** `references`: what stacks use. `manager`: what a manager holds. */
export type SecretSourceRole = "references" | "manager";

export interface SecretSourceDescription {
  /** The source id from configuration. */
  readonly id: string;
  /** "stack-refs" | "vaultwarden" | "fake" | later others. */
  readonly kind: string;
  readonly roles: readonly SecretSourceRole[];
}

export interface SecretListing {
  /** Managed secrets; empty unless the source has the `manager` role. */
  readonly secrets: SecretMeta[];
  /** References; empty unless the source has the `references` role. */
  readonly references: SecretRef[];
  readonly issues: SecretSourceIssue[];
}

export interface SecretSourcePort {
  describe(): SecretSourceDescription;
  /** A `deadline` already past throws Unreachable. */
  list(deadline: Date): Promise<SecretListing>;
}
