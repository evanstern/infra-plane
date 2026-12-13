// Credential broker on the wire (spec 115, ADR-0101): which adapter serves each target kind, where
// its root secret comes from (a name, never a value), and the ids of recently issued credentials.
// Every object is strict and none has a value field, so a value that reaches a parser is refused.
import { z } from "zod";

export const CREDENTIAL_KINDS = ["proxmox", "github"] as const;
export const credentialKindSchema = z.enum(CREDENTIAL_KINDS);
export type CredentialKind = z.infer<typeof credentialKindSchema>;

/** What an apply's audit entry records about the credential it used. */
export const credentialAuditSchema = z
  .object({
    id: z.string(),
    kind: credentialKindSchema,
    expiresAt: z.string(),
  })
  .strict();
export type CredentialAudit = z.infer<typeof credentialAuditSchema>;

export const credentialAdapterRowSchema = z
  .object({
    kind: credentialKindSchema,
    /** "static", "proxmox", "github-app" or "fake". */
    adapter: z.string(),
    /** True when the adapter mints a credential per action; false for the static default. */
    mints: z.boolean(),
    /** The root secret source by name ("env", "vaultwarden") and the item or variable name. */
    rootSource: z.string().nullable(),
    rootName: z.string().nullable(),
  })
  .strict();
export type CredentialAdapterRow = z.infer<typeof credentialAdapterRowSchema>;

export const CREDENTIAL_STATES = ["issued", "revoked", "revoke_failed", "expired"] as const;
export const credentialRowSchema = z
  .object({
    id: z.string(),
    kind: credentialKindSchema,
    adapter: z.string(),
    planId: z.string().nullable(),
    purpose: z.string(),
    issuedAt: z.string(),
    expiresAt: z.string(),
    revokedAt: z.string().nullable(),
    state: z.enum(CREDENTIAL_STATES),
  })
  .strict();
export type CredentialRow = z.infer<typeof credentialRowSchema>;

/** GET /api/credentials. */
export const credentialsViewSchema = z
  .object({
    adapters: z.array(credentialAdapterRowSchema),
    recent: z.array(credentialRowSchema),
    readAt: z.string(),
  })
  .strict();
export type CredentialsView = z.infer<typeof credentialsViewSchema>;
