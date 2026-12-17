// Delegated credentials (spec 180, ADR-0135): the per-upstream opt-in an upstream's config carries,
// the audit shape a delegated call adds, and the Inbox kind that asks an operator to sign in again.
// Nothing here can hold a token, a key or a secret: only names, ids and times.
import { z } from "zod";

/** The delegation adapters an upstream may name (D4). None is on by assumption. */
export const DELEGATION_ADAPTERS = ["self-issued", "keycloak", "fake"] as const;
export const delegationAdapterSchema = z.enum(DELEGATION_ADAPTERS);
export type DelegationAdapterName = z.infer<typeof delegationAdapterSchema>;

export const DELEGATION_TTL_MIN_SECONDS = 60;
export const DELEGATION_TTL_MAX_SECONDS = 3600;
export const DELEGATION_TTL_DEFAULT_SECONDS = 300;

const scopeSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\x21\x23-\x5b\x5d-\x7e]+$/, "must be an OAuth scope token (no spaces or quotes)");

/** `delegation` on an upstream (file entry or app record), D4. */
export const upstreamDelegationSchema = z
  .object({
    adapter: delegationAdapterSchema,
    /** The audience (`aud`) the upstream expects; never a secret. */
    audience: z.string().min(1).max(512),
    scopes: z.array(scopeSchema).max(32).optional(),
    ttlSeconds: z
      .number()
      .int()
      .min(DELEGATION_TTL_MIN_SECONDS)
      .max(DELEGATION_TTL_MAX_SECONDS)
      .optional(),
  })
  .strict();
export type UpstreamDelegation = z.infer<typeof upstreamDelegationSchema>;

/** What a delegated call adds to a gateway audit entry's target (D9): ids and times, never tokens. */
export const delegationAuditSchema = z
  .object({
    adapter: delegationAdapterSchema,
    tokenId: z.string().min(1),
    audience: z.string().min(1),
    expiresAt: z.string(),
  })
  .strict();
export type DelegationAudit = z.infer<typeof delegationAuditSchema>;

/** The Inbox kind that tells an operator their agent's calls need a Keycloak sign-in (D7). */
export const DELEGATION_SIGN_IN_NEEDED_KIND = "delegation.sign_in_needed";

/**
 * Settings status of the gateway's caller authentication and delegation (D1, D3). Read only: it
 * comes from the deployment config and carries no key, secret or token, only whether each part is on.
 */
export const gatewayCallerAuthStatusSchema = z
  .object({
    oauth: z
      .object({
        enabled: z.boolean(),
        issuer: z.string().nullable(),
        audience: z.string().nullable(),
        upstreamsClaim: z.string(),
      })
      .strict(),
    delegation: z
      .object({
        adapters: z.array(delegationAdapterSchema),
      })
      .strict(),
  })
  .strict();
export type GatewayCallerAuthStatus = z.infer<typeof gatewayCallerAuthStatusSchema>;
