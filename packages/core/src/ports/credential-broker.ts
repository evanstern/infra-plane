// Credential-broker port (spec 115, ADR-0101): one short-lived credential per write action, issued
// by the target system itself and revoked when the action ends. An `IssuedCredential` keeps its
// value in a closure behind `reveal()`; `toJSON()`, `toString()` and `inspect` show the id only, so
// a value cannot reach a log line, an audit entry or an API response by accident. Only a write
// adapter calls `reveal()`, and only to build one request. Adapters throw only PortError and never
// put a value in a message.
import { inspect } from "node:util";
import type { CredentialAudit, CredentialKind } from "@infra-plane/contracts";

export type { CredentialAudit, CredentialKind };

/** What the credential is for. `paths` are Proxmox ACL paths; `repo` and `permissions` are GitHub's. */
export type CredentialTarget =
  | { readonly kind: "proxmox"; readonly paths: readonly string[] }
  | {
      readonly kind: "github";
      /** `owner/name`. */
      readonly repo: string;
      /** GitHub App permission names to their level, for example `{ contents: "write" }`. */
      readonly permissions: Readonly<Record<string, "read" | "write">>;
    };

export interface CredentialRequest {
  readonly target: CredentialTarget;
  /** One line for the audit and the settings page, never a value. */
  readonly purpose: string;
  readonly planId: string | null;
  /**
   * Lifetime asked for, in whole seconds, at least 1. The adapter gives the shortest lifetime its
   * target allows (GitHub fixes one hour) and reports the true expiry on the credential.
   */
  readonly ttlSeconds: number;
}

export interface IssuedCredential {
  /** Not a secret: safe to log, audit and show. */
  readonly id: string;
  readonly kind: CredentialKind;
  readonly expiresAt: Date;
  /** The value, for the write adapter that makes the call. Never log, store or return it. */
  reveal(): string;
  toJSON(): { id: string };
}

/** Builds a credential whose value lives only in this closure. */
export const createIssuedCredential = (
  info: { readonly id: string; readonly kind: CredentialKind; readonly expiresAt: Date },
  value: string,
): IssuedCredential => {
  const credential: IssuedCredential = {
    id: info.id,
    kind: info.kind,
    expiresAt: info.expiresAt,
    reveal: () => value,
    toJSON: () => ({ id: info.id }),
  };
  Object.defineProperty(credential, "toString", { value: () => `credential:${info.id}` });
  Object.defineProperty(credential, inspect.custom, {
    value: () => `IssuedCredential { id: '${info.id}' }`,
  });
  return credential;
};

/** The audit view of a credential: id, kind and expiry. */
export const credentialAudit = (c: IssuedCredential): CredentialAudit => ({
  id: c.id,
  kind: c.kind,
  expiresAt: c.expiresAt.toISOString(),
});

export interface CredentialBrokerCapabilities {
  /** False for the static adapter: it hands back the configured long-lived secret. */
  readonly mints: boolean;
  /** The longest lifetime the adapter can give, or null when the target sets it. */
  readonly maxTtlSeconds: number | null;
}

export interface CredentialBrokerPort {
  /** "static", "proxmox", "github-app" or "fake". */
  readonly name: string;
  readonly kind: CredentialKind;
  capabilities(): CredentialBrokerCapabilities;
  /**
   * Issues a credential for the request. Throws Unreachable when the target cannot be reached,
   * Forbidden when the root secret is refused, Invalid for a request the adapter cannot serve.
   */
  issue(req: CredentialRequest, deadline: Date): Promise<IssuedCredential>;
  /**
   * Ends a credential issued by this adapter. Revoking an id the target no longer has is not an
   * error (the credential may have expired). Throws Unreachable when the target cannot be reached.
   */
  revoke(id: string, deadline: Date): Promise<void>;
}
