// Authorization on the wire (ADR-0100, spec 113): roles, bindings, the check-access form and the
// caller's own rights. The core's port uses the same constants.
import { z } from "zod";

/**
 * `household` (ADR-0126) is the one role that is not a rung of the ladder: it may read the status
 * page and nothing else.
 */
export const AUTHZ_ROLES = ["owner", "operator", "viewer", "household"] as const;
export const authzRoleSchema = z.enum(AUTHZ_ROLES);
export type AuthzRoleView = z.infer<typeof authzRoleSchema>;

export const AUTHZ_ACTIONS = [
  "read",
  "record",
  "change",
  "plan.propose",
  "plan.approve",
  "plan.apply",
  "plan.reject",
  "settings.manage",
] as const;
export const authzActionSchema = z.enum(AUTHZ_ACTIONS);
export type AuthzActionView = z.infer<typeof authzActionSchema>;

/** Agent key tiers (ADR-0100 decision 5). */
export const AUTHZ_TIERS = ["read-only", "reversible", "destructive"] as const;
export const authzTierSchema = z.enum(AUTHZ_TIERS);
export type AuthzTierView = z.infer<typeof authzTierSchema>;

export const authzPrincipalKindSchema = z.enum(["user", "group", "agent"]);

export const authzBindingPrincipalSchema = z.object({
  kind: authzPrincipalKindSchema,
  id: z.string().min(1).max(200),
});

/** `all`, or the entity keys a role covers (and everything under them). */
export const authzScopeSchema = z.union([
  z.literal("all"),
  z.array(z.string().min(1).max(300)).min(1).max(200),
]);

export const authzBindingSchema = z.object({
  id: z.string(),
  principal: authzBindingPrincipalSchema,
  role: authzRoleSchema,
  scope: authzScopeSchema,
  createdBy: z.string(),
  createdAt: z.string(),
});
export type AuthzBindingView = z.infer<typeof authzBindingSchema>;

/** POST and PUT /api/authz/bindings. */
export const authzBindingInputSchema = z.object({
  principal: authzBindingPrincipalSchema,
  role: authzRoleSchema,
  scope: authzScopeSchema,
});
export type AuthzBindingInput = z.infer<typeof authzBindingInputSchema>;

export const authzPersonSchema = z.object({
  subject: z.string(),
  displayName: z.string(),
  groups: z.array(z.string()),
  lastSeenAt: z.string(),
});

export const authzStatusSchema = z.object({
  engine: z.string(),
  enforcing: z.boolean(),
  policySources: z.array(z.string()),
  policiesValid: z.boolean(),
  policyErrors: z.array(z.object({ policyId: z.string(), message: z.string() })),
});

/** GET /api/authz: everything the People and access page shows. */
export const authzOverviewSchema = z.object({
  status: authzStatusSchema,
  bindings: z.array(authzBindingSchema),
  people: z.array(authzPersonSchema),
  /** Agent keys, so a binding can name one. */
  agentKeys: z.array(z.object({ id: z.string(), name: z.string(), tier: authzTierSchema })),
});
export type AuthzOverview = z.infer<typeof authzOverviewSchema>;

/** POST /api/authz/check: asks what a principal may do, without doing it. */
export const checkAccessRequestSchema = z.object({
  principal: authzBindingPrincipalSchema,
  action: authzActionSchema,
  resource: z.string().min(1).max(300),
  destructive: z.boolean().optional(),
});
export type CheckAccessRequest = z.infer<typeof checkAccessRequestSchema>;

export const checkAccessResultSchema = z.object({
  decision: z.enum(["allow", "deny"]),
  policyIds: z.array(z.string()),
  reason: z.string(),
});
export type CheckAccessResult = z.infer<typeof checkAccessResultSchema>;

/** GET /api/authz/me: what the signed-in person may do, for the web app to show or hide controls. */
export const authzMeSchema = z.object({
  engine: z.string(),
  enforcing: z.boolean(),
  /** True when the person may manage Settings and access. */
  settings: z.boolean(),
  /** True when the person may change anything at all (any operator or owner binding). */
  canChange: z.boolean(),
  /** True when the person holds the household role and no other: the web app shows only /status. */
  householdOnly: z.boolean().optional(),
});
export type AuthzMe = z.infer<typeof authzMeSchema>;

export const authzBindingIdParamSchema = z.object({ id: z.string().min(1) });
