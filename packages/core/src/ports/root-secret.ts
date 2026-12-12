// Root-secret port (spec 115, ADR-0101): the one path that returns a root value, and only into a
// credential broker. The value is held for the issue call and dropped. Adapters throw only
// PortError (NotFound for an unknown ref, Forbidden when the source refuses, Unreachable) and never
// put a value or a response body in a message.
import type { CredentialKind } from "@infra-plane/contracts";

export interface RootSecretRef {
  readonly kind: CredentialKind;
  /** The variable name (env) or `item/field` (vaultwarden). Not a secret. */
  readonly name: string;
}

export interface RootSecretPort {
  /** "env" or "vaultwarden". */
  readonly name: string;
  read(ref: RootSecretRef, deadline: Date): Promise<string>;
}
