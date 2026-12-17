// Authorization port (ADR-0100, spec 113). One decision point that says who or what may run which
// action on which resource, for people and agents alike. Adapters: `legacy` (every operator may do
// everything), `cedar` (the Cedar WASM engine, packages/authz-cedar) and a `fake` for tests.

import { AUTHZ_ACTIONS, AUTHZ_ROLES, AUTHZ_TIERS } from "@infra-plane/contracts";

export { AUTHZ_ACTIONS, AUTHZ_ROLES, AUTHZ_TIERS };
export type AuthzRole = (typeof AUTHZ_ROLES)[number];
export type AuthzAction = (typeof AUTHZ_ACTIONS)[number];
/**
 * The action of one tool call (ADR-0133): `tool:<operation id>` for a core operation, `ext.read` or
 * `ext.change` for a pass-through tool. Each is a member of a coarse action group (`AuthzAction`).
 */
export type AuthzToolAction =
  | `tool:${string}`
  | "ext.read"
  | "ext.change"
  // The sandbox (ADR-0136, spec 181): `sandbox.open` is in the `change` group; `sandbox.open.elevated`
  // is in no group, so only a policy a deployment writes can allow it (agents, limits over the defaults).
  | "sandbox.open"
  | "sandbox.open.elevated";
/** What a request names: a coarse action, or one tool's own action. */
export type AuthzRequestAction = AuthzAction | AuthzToolAction;
/** Agent tiers (ADR-0100 decision 5): what an agent key may do, whatever tools it lists. */
export type AuthzTier = (typeof AUTHZ_TIERS)[number];

/** The root every resource sits under; the scope `all` is a binding on it. */
export const ESTATE_RESOURCE = "estate";
/** The resource of Settings and access management. */
export const SETTINGS_RESOURCE = "settings";
/** The resource of the household status page (ADR-0126): the one thing a household role may read. */
export const HOUSEHOLD_RESOURCE = "household-status";

export type AuthzPrincipal =
  | { readonly kind: "user"; readonly id: string; readonly groups: readonly string[] }
  | { readonly kind: "agent"; readonly id: string; readonly tier: AuthzTier };

export interface AuthzResource {
  /** An entity key (`vm:100`, `stack:host/name`, ...), or `estate` / `settings`. */
  readonly key: string;
  /** Keys of the resource's ancestors in the inventory tree, nearest first, without `estate`. */
  readonly ancestors: readonly string[];
}

/** Facts about the call that a policy may test. */
export interface AuthzContext {
  /** The effect class of the operation (ADR-0022). */
  readonly effect?: "read" | "ui" | "record" | "change";
  /** False for a change that the operation itself marks destructive. */
  readonly reversible?: boolean;
  /** A destructive plan (destructive hint or risky, ADR-0041). */
  readonly destructive?: boolean;
  /** The caller proposed the plan this request is about. */
  readonly proposedBySelf?: boolean;
  /**
   * How many other people could approve this plan: owners, and operators whose scope covers it,
   * not counting the caller; a group binding counts as one, since its members cannot be listed.
   * The service computes it for a plan approval. Absent means "assume another approver exists".
   */
  readonly otherApprovers?: number;
  /** The tool's validated input, cut to the attributes the generated schema types (ADR-0133 d3). */
  readonly input?: Readonly<Record<string, unknown>>;
  /** Whether the turn read untrusted content (ADR-0127 decision 6). `clean` until TASK-202 sets it. */
  readonly taint?: "clean" | "tainted";
  /** A pass-through tool's server and tool name (`ext.read`, `ext.change`). */
  readonly server?: string;
  readonly tool?: string;
  /** What a sandbox open asks for (`sandbox.open`, `sandbox.open.elevated`). */
  readonly sandbox?: {
    readonly image: string;
    readonly cpu: number;
    readonly memoryMb: number;
    readonly diskMb: number;
    readonly network: string;
    readonly purpose: string;
  };
  /** The call carries a delegated credential for the upstream (spec 180 D9); `ext.*` only. */
  readonly delegated?: boolean;
}

export interface AuthzBindingPrincipal {
  readonly kind: "user" | "group" | "agent";
  readonly id: string;
}

/** A role given to a subject, a group or an agent key over a scope. */
export interface AuthzBinding {
  readonly id: string;
  readonly principal: AuthzBindingPrincipal;
  readonly role: AuthzRole;
  /** `all`, or the entity keys the role covers (and everything under them). */
  readonly scope: "all" | readonly string[];
  readonly createdBy: string;
  readonly createdAt: string;
}

export interface AuthzRequest {
  readonly principal: AuthzPrincipal;
  readonly action: AuthzRequestAction;
  /** The coarse group the action belongs to; absent when `action` is itself a coarse action. */
  readonly group?: AuthzAction;
  readonly resource: AuthzResource;
  readonly context: AuthzContext;
  /** The bindings that can apply to the principal (its own and its groups'). */
  readonly bindings: readonly AuthzBinding[];
}

export interface AuthzDecision {
  readonly decision: "allow" | "deny";
  /** Ids of the policies that decided (a binding's id for a role grant); empty for a default deny. */
  readonly policyIds: readonly string[];
  /** A short reason that never names other people's bindings. */
  readonly reason: string;
  /**
   * Set on an allow when policies marked `@mode("log-only")` would have denied it (ADR-0133
   * decision 7): their ids. The decision itself is unchanged.
   */
  readonly wouldDeny?: { readonly policyIds: readonly string[] };
}

export interface AuthzValidation {
  readonly ok: boolean;
  readonly errors: readonly { readonly policyId: string; readonly message: string }[];
}

export interface AuthzCapabilities {
  /** The adapter's name: `legacy`, `cedar`, `fake`. */
  readonly engine: string;
  /** True when the adapter enforces roles and scopes; false for `legacy`. */
  readonly roles: boolean;
  /** Policy files in use, as names only. */
  readonly policySources: readonly string[];
}

export interface AuthorizationPort {
  decide(request: AuthzRequest): AuthzDecision;
  /** Start-up check: the schema and every policy. A policy that fails is named. */
  validate(): AuthzValidation;
  capabilities(): AuthzCapabilities;
}
