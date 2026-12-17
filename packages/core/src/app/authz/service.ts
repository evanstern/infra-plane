// The authorization service (ADR-0100, spec 113): the one decision point every surface asks.
// It resolves a caller into a principal (a person with their groups, or an agent key with its
// tier), loads the role bindings that can apply, places the resource in the inventory tree and asks
// the port. It also owns the bindings (records of type `authz-binding`) and the people seen at
// sign-in (`authz-person`). With the `legacy` adapter it is a pass-through that costs nothing.
import type { Actor, AuditSurface } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import {
  AUTHZ_ROLES,
  AUTHZ_TIERS,
  type AuthorizationPort,
  type AuthzAction,
  type AuthzBinding,
  type AuthzBindingPrincipal,
  type AuthzContext,
  type AuthzDecision,
  type AuthzPrincipal,
  type AuthzRequestAction,
  type AuthzRole,
  type AuthzTier,
  type AuthzValidation,
  ESTATE_RESOURCE,
  HOUSEHOLD_RESOURCE,
  SETTINGS_RESOURCE,
} from "../../ports/authorization.js";
import type { Identity } from "../../ports/identity.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { AuditService } from "../audit-service.js";
import { flatParentage, type Parentage } from "./resources.js";
import { tierOfToolSet } from "./tier.js";

interface BindingRecord extends StoredRecord {
  readonly principal: AuthzBindingPrincipal;
  readonly role: AuthzRole;
  readonly scope: "all" | readonly string[];
  readonly createdBy: string;
  readonly createdAtIso: string;
}

interface PersonRecord extends StoredRecord {
  readonly subject: string;
  readonly displayName: string;
  readonly groups: readonly string[];
  readonly lastSeenAt: string;
}

export interface PersonView {
  readonly subject: string;
  readonly displayName: string;
  readonly groups: readonly string[];
  readonly lastSeenAt: string;
}

export interface BindingInput {
  readonly principal: AuthzBindingPrincipal;
  readonly role: AuthzRole;
  readonly scope: "all" | readonly string[];
}

/** A binding as the people-and-access page shows it. */
export interface AuthzStatus {
  readonly engine: string;
  /** True when roles and scopes are enforced (`cedar`); false for `legacy`. */
  readonly enforcing: boolean;
  readonly policySources: readonly string[];
  readonly validation: AuthzValidation;
}

export interface CheckAccessInput {
  readonly principal: AuthzBindingPrincipal;
  readonly action: AuthzAction;
  readonly resource: string;
  readonly context?: AuthzContext;
  /** The tier when the principal is an agent key; read from the key when absent. */
  readonly tier?: AuthzTier;
}

export interface CheckAccessResult extends AuthzDecision {
  readonly principal: AuthzBindingPrincipal;
  readonly action: AuthzAction;
  readonly resource: string;
}

export interface EnforceInfo {
  readonly surface: AuditSurface;
  /** The tool or route the call came through, for the audit entry. */
  readonly tool: string;
  readonly planId?: string | null;
}

export interface AuthorizationService {
  readonly engine: string;
  /** True when roles and scopes are enforced; false under `legacy`, where everything passes. */
  readonly enforcing: boolean;
  /**
   * Decides, never throws, writes nothing. `group` is the coarse action a tool action belongs to
   * (ADR-0133); absent when `action` is itself coarse.
   */
  check(
    actor: Actor,
    action: AuthzRequestAction,
    resource: string,
    context?: AuthzContext,
    group?: AuthzAction,
  ): Promise<AuthzDecision>;
  /** Decides; a denial is audited with the deciding policy ids and thrown as `authz.denied`. */
  enforce(
    actor: Actor,
    action: AuthzAction,
    resource: string,
    context: AuthzContext | undefined,
    info: EnforceInfo,
  ): Promise<void>;
  /** The `authz.denied` error for a decision; writes nothing (the calling surface audits it). */
  refusal(action: AuthzAction, resource: string, decision: AuthzDecision): GateError;
  /** Writes the `authz.denied` audit entry for a denial and returns the error to throw. */
  denied(
    actor: Actor,
    action: AuthzAction,
    resource: string,
    decision: AuthzDecision,
    info: EnforceInfo,
  ): Promise<GateError>;
  /** True when the actor may read this entity. */
  canRead(actor: Actor, key: string): Promise<boolean>;
  /** Keeps the items whose entity the actor may read; items naming no entity need an unscoped read. */
  filterReadable<T>(
    actor: Actor,
    items: readonly T[],
    keyOf: (item: T) => string | null | undefined,
  ): Promise<T[]>;
  /**
   * True when an agent key's tier alone permits the action (ignores bindings): the MCP tools/list
   * filter, so a read-only key is not offered a tool it can never use.
   */
  tierAllows(keyId: string, action: AuthzAction, context?: AuthzContext): Promise<boolean>;
  /**
   * True when policy lets this caller offer the tool: decided with the tool's action, the estate as
   * resource, no `context.input`, and the caller's role replaced by a probe grant over everything
   * (as `tierAllows` does), so only a forbid or a tier hides a tool; a role or scope gap still
   * shows at call time (ADR-0133 decision 6). Always true under `legacy`.
   */
  toolAllowed(
    actor: Actor,
    action: AuthzRequestAction,
    group: AuthzAction,
    context?: AuthzContext,
  ): Promise<boolean>;
  /**
   * How many other people could approve a plan on this resource: owners, and operators whose scope
   * covers it, without the actor. A group binding that covers it counts as one (its members cannot
   * be listed). Agent keys never count.
   */
  otherApprovers(actor: Actor, resource: string): Promise<number>;
  /**
   * True when the actor holds a binding that is not the household role, so a scope-filtered list
   * may be served to them. A household person is refused every list (ADR-0126).
   */
  mayList(actor: Actor): Promise<boolean>;
  /**
   * True when the actor may read the household status page (ADR-0126): a household binding, or
   * any other binding (an operator or viewer sees the page too). Always true for a signed-in
   * person under `legacy`, where every operator may do everything.
   */
  canViewHousehold(actor: Actor): Promise<boolean>;
  /** True when the actor holds the household role and no other: the web app shows them /status only. */
  householdOnly(actor: Actor): Promise<boolean>;
  /** The roles the actor holds anywhere (every operator is an owner under `legacy`). */
  rolesOf(actor: Actor): Promise<AuthzRole[]>;
  listBindings(): Promise<AuthzBinding[]>;
  addBinding(by: string, input: BindingInput): Promise<AuthzBinding>;
  updateBinding(id: string, input: BindingInput): Promise<AuthzBinding>;
  removeBinding(id: string): Promise<void>;
  /** Seeds owner bindings from the operator settings when no owner exists; returns how many. */
  seedOwners(operator: {
    readonly subjects: readonly string[];
    readonly groups: readonly string[];
  }): Promise<number>;
  /** Seeds bindings from a bindings file; one that already exists is left alone. Returns how many. */
  seedBindings(bindings: readonly BindingInput[]): Promise<number>;
  /** True when this identity may sign in because of a binding (by subject or by group). */
  admits(identity: Pick<Identity, "subject" | "groups">): Promise<boolean>;
  rememberPerson(identity: Identity): Promise<void>;
  listPeople(): Promise<PersonView[]>;
  checkAccess(input: CheckAccessInput): Promise<CheckAccessResult>;
  status(): AuthzStatus;
}

export interface AuthorizationServiceOptions {
  readonly store: RecordStorePort;
  readonly port: AuthorizationPort;
  readonly audit: AuditService;
  readonly clock?: () => Date;
  readonly parentage?: Parentage;
}

const SCOPE_KEY = /^[a-z][a-z0-9-]*:\S.*$/;
const MAX_SCOPE = 200;
const PAGE = 200;
const CACHE_MS = 1500;

export class AuthzInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthzInputError";
  }
}

export const isAuthzTier = (v: unknown): v is AuthzTier =>
  (AUTHZ_TIERS as readonly unknown[]).includes(v);

const roleNeeded = (action: AuthzAction, resource?: string): string =>
  resource === HOUSEHOLD_RESOURCE
    ? "household"
    : action === "read"
      ? "viewer"
      : action === "settings.manage"
        ? "owner"
        : "operator";

const toBinding = (r: BindingRecord): AuthzBinding => ({
  id: r.id,
  principal: r.principal,
  role: r.role,
  scope: r.scope,
  createdBy: r.createdBy,
  createdAt: r.createdAtIso,
});

export const createAuthorizationService = (
  opts: AuthorizationServiceOptions,
): AuthorizationService => {
  const { store, port, audit } = opts;
  const clock = opts.clock ?? (() => new Date());
  const parentage = opts.parentage ?? flatParentage;
  const caps = port.capabilities();
  const enforcing = caps.roles;
  let cache: { at: number; items: AuthzBinding[] } | null = null;

  const loadBindings = async (): Promise<AuthzBinding[]> => {
    const now = clock().getTime();
    if (cache && now - cache.at < CACHE_MS) return cache.items;
    const items: AuthzBinding[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.query<BindingRecord>(
        "authz-binding",
        {},
        cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
      );
      items.push(...page.items.filter((r) => r.removed !== true).map(toBinding));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    items.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    cache = { at: now, items };
    return items;
  };
  const invalidate = (): void => {
    cache = null;
  };

  const groupsOf = async (subject: string): Promise<readonly string[]> =>
    (await store.get<PersonRecord>("authz-person", `person:${subject}`))?.groups ?? [];

  const tierOf = async (keyId: string): Promise<AuthzTier> => {
    const rec = await store.get<StoredRecord & { tier?: unknown; toolSet?: unknown }>(
      "agent-key",
      keyId,
    );
    if (rec && isAuthzTier(rec.tier)) return rec.tier;
    return tierOfToolSet(typeof rec?.toolSet === "string" ? rec.toolSet : null);
  };

  const principalOf = async (actor: Actor): Promise<AuthzPrincipal | null> => {
    if (actor.kind === "operator") {
      return {
        kind: "user",
        id: actor.subject,
        groups: enforcing ? await groupsOf(actor.subject) : [],
      };
    }
    if (actor.kind === "agent") {
      return {
        kind: "agent",
        id: actor.keyId,
        tier: enforcing ? await tierOf(actor.keyId) : "destructive",
      };
    }
    return null;
  };

  const relevant = (p: AuthzPrincipal, all: readonly AuthzBinding[]): AuthzBinding[] => {
    const mine = all.filter((b) =>
      p.kind === "user"
        ? (b.principal.kind === "user" && b.principal.id === p.id) ||
          (b.principal.kind === "group" && p.groups.includes(b.principal.id))
        : b.principal.kind === "agent" && b.principal.id === p.id,
    );
    // An agent key with no binding of its own keeps working as an operator over everything,
    // capped by its tier (spec 113 D7); an owner can bind it to a narrower scope.
    if (p.kind === "agent" && mine.length === 0) {
      return [
        {
          id: "implicit-agent",
          principal: { kind: "agent", id: p.id },
          role: "operator",
          scope: "all",
          createdBy: "system",
          createdAt: "",
        },
      ];
    }
    return mine;
  };

  const decide = async (
    principal: AuthzPrincipal,
    action: AuthzRequestAction,
    resource: string,
    context: AuthzContext,
    forced?: readonly AuthzBinding[],
    group?: AuthzAction,
  ): Promise<AuthzDecision> => {
    const grouped = group === undefined || group === action ? {} : { group };
    if (!enforcing) {
      return port.decide({
        principal,
        action,
        ...grouped,
        resource: { key: resource, ancestors: [] },
        context,
        bindings: [],
      });
    }
    const bindings = forced ?? relevant(principal, await loadBindings());
    const ancestors =
      resource === ESTATE_RESOURCE ||
      resource === SETTINGS_RESOURCE ||
      resource === HOUSEHOLD_RESOURCE
        ? []
        : [...(await parentage.ancestors(resource))];
    return port.decide({
      principal,
      action,
      ...grouped,
      resource: { key: resource, ancestors },
      context,
      bindings,
    });
  };

  const check: AuthorizationService["check"] = async (
    actor,
    action,
    resource,
    context = {},
    group,
  ) => {
    if (actor.kind === "anonymous") {
      return { decision: "deny", policyIds: [], reason: "no signed-in caller" };
    }
    if (actor.kind === "system") {
      // The scheduler may plan, never approve or manage settings (unchanged).
      const coarse = group ?? action;
      const never =
        coarse === "plan.approve" || coarse === "plan.reject" || coarse === "settings.manage";
      return never
        ? { decision: "deny", policyIds: ["system"], reason: "the scheduler cannot do that" }
        : { decision: "allow", policyIds: ["system"], reason: "scheduler" };
    }
    const principal = await principalOf(actor);
    if (principal === null) return { decision: "deny", policyIds: [], reason: "unknown caller" };
    return decide(principal, action, resource, context, undefined, group);
  };

  const refusal: AuthorizationService["refusal"] = (action, resource, d) => {
    const policies = d.policyIds.length > 0 ? ` (${d.policyIds.join(", ")})` : "";
    const message =
      d.reason !== "" && d.policyIds.length > 0
        ? `${d.reason}${policies}`
        : `${action} on ${resource} needs the ${roleNeeded(action, resource)} role${resource === ESTATE_RESOURCE ? " over everything" : " in scope"}`;
    return new GateError("authz.denied", message, { action, resource, policyIds: d.policyIds });
  };

  const denied: AuthorizationService["denied"] = async (actor, action, resource, d, info) => {
    const err = refusal(action, resource, d);
    await audit.record({
      // A denial is a refusal, recorded as a change (ADR-0085).
      kind: "change",
      actor,
      surface: info.surface,
      tool: "authz.denied",
      target: { action, resource, via: info.tool },
      args: { action, resource, policyIds: d.policyIds },
      planId: info.planId ?? null,
      outcome: "refused",
      reason: err.message,
      authz: { decision: "deny", policyIds: [...d.policyIds] },
    });
    return err;
  };

  const validateInput = (input: BindingInput): void => {
    if (!(AUTHZ_ROLES as readonly string[]).includes(input.role)) {
      throw new AuthzInputError("role must be owner, operator, viewer or household");
    }
    if (!["user", "group", "agent"].includes(input.principal.kind)) {
      throw new AuthzInputError("principal kind must be user, group or agent");
    }
    const id = input.principal.id.trim();
    if (id === "" || id.length > 200)
      throw new AuthzInputError("principal id must be 1 to 200 characters");
    if (input.scope !== "all") {
      if (input.scope.length === 0)
        throw new AuthzInputError("scope must be `all` or name at least one entity");
      if (input.scope.length > MAX_SCOPE)
        throw new AuthzInputError(`scope names at most ${MAX_SCOPE} entities`);
      for (const k of input.scope) {
        if (!SCOPE_KEY.test(k))
          throw new AuthzInputError(`"${k}" is not an entity key such as vm:100 or node:name`);
      }
    }
    if (input.role === "owner" && input.scope !== "all") {
      throw new AuthzInputError("an owner binding covers everything; its scope must be `all`");
    }
    if (input.role === "household") {
      if (input.scope !== "all") {
        throw new AuthzInputError(
          "a household binding covers the status page only; its scope must be `all`",
        );
      }
      if (input.principal.kind === "agent") {
        throw new AuthzInputError("an agent key cannot hold the household role");
      }
    }
  };

  const normalize = (input: BindingInput): BindingInput => ({
    principal: { kind: input.principal.kind, id: input.principal.id.trim() },
    role: input.role,
    scope: input.scope === "all" ? "all" : [...new Set(input.scope.map((k) => k.trim()))],
  });

  const ownerCountExcluding = (all: readonly AuthzBinding[], id: string): number =>
    all.filter((b) => b.role === "owner" && b.id !== id).length;

  const lastOwner = (): GateError =>
    new GateError("authz.last_owner", "at least one owner binding must remain");

  return {
    engine: caps.engine,
    enforcing,
    check,
    refusal,
    denied,

    async enforce(actor, action, resource, context, info) {
      if (!enforcing && actor.kind === "operator") return;
      const d = await check(actor, action, resource, context);
      if (d.decision === "allow") return;
      throw await denied(actor, action, resource, d, info);
    },

    async canRead(actor, key) {
      if (!enforcing && actor.kind !== "anonymous") return true;
      return (await check(actor, "read", key, { effect: "read" })).decision === "allow";
    },

    async filterReadable<T>(
      actor: Actor,
      items: readonly T[],
      keyOf: (item: T) => string | null | undefined,
    ) {
      if (!enforcing && actor.kind !== "anonymous") return [...items];
      const memo = new Map<string, boolean>();
      // A person, a system caller or an anonymous one resolves once for the whole list, not once
      // per entity: a long Timeline would otherwise read the person record for every row.
      const principal =
        actor.kind === "operator" || actor.kind === "agent" ? await principalOf(actor) : null;
      const forced = principal === null ? undefined : relevant(principal, await loadBindings());
      const may = async (key: string): Promise<boolean> => {
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
        const ok =
          (principal !== null && forced !== undefined
            ? await decide(principal, "read", key, { effect: "read" }, forced)
            : await check(actor, "read", key, { effect: "read" })
          ).decision === "allow";
        memo.set(key, ok);
        return ok;
      };
      const out: T[] = [];
      for (const item of items) {
        const key = keyOf(item);
        if (await may(key == null ? ESTATE_RESOURCE : key)) out.push(item);
      }
      return out;
    },

    async tierAllows(keyId, action, context = {}) {
      if (!enforcing) return true;
      const d = await decide(
        { kind: "agent", id: keyId, tier: await tierOf(keyId) },
        action,
        ESTATE_RESOURCE,
        context,
        [
          {
            id: "tier-probe",
            principal: { kind: "agent", id: keyId },
            role: "operator",
            scope: "all",
            createdBy: "system",
            createdAt: "",
          },
        ],
      );
      return d.decision === "allow";
    },

    async toolAllowed(actor, action, group, context = {}) {
      if (!enforcing || actor.kind === "system") return true;
      const principal = await principalOf(actor);
      if (principal === null) return false;
      const probe: AuthzBinding = {
        id: "tool-probe",
        principal: { kind: principal.kind === "agent" ? "agent" : "user", id: principal.id },
        // A person's probe is an owner (so settings tools are not hidden by the role ladder); an
        // agent key's an operator, as in `tierAllows`.
        role: principal.kind === "agent" ? "operator" : "owner",
        scope: "all",
        createdBy: "system",
        createdAt: "",
      };
      const d = await decide(principal, action, ESTATE_RESOURCE, context, [probe], group);
      return d.decision === "allow";
    },

    async rolesOf(actor) {
      if (!enforcing) return actor.kind === "operator" ? ["owner"] : [];
      const principal = await principalOf(actor);
      if (principal === null) return [];
      return [...new Set(relevant(principal, await loadBindings()).map((b) => b.role))];
    },

    async otherApprovers(actor, resource) {
      if (!enforcing) return 1;
      const ancestors =
        resource === ESTATE_RESOURCE || resource === SETTINGS_RESOURCE
          ? []
          : await parentage.ancestors(resource);
      const chain = new Set([ESTATE_RESOURCE, resource, ...ancestors]);
      const self = actor.kind === "operator" ? actor.subject : null;
      const people = new Set<string>();
      const groups = new Set<string>();
      for (const b of await loadBindings()) {
        if (b.role !== "owner" && b.role !== "operator") continue;
        if (b.scope !== "all" && !b.scope.some((k) => chain.has(k))) continue;
        if (b.principal.kind === "user" && b.principal.id !== self) people.add(b.principal.id);
        else if (b.principal.kind === "group") groups.add(b.principal.id);
      }
      // A group approves through its members, and only a person who has signed in is known to be
      // one. A group whose only known member is the actor adds no other approver (spec 113, the
      // sole-approver rule): otherwise a deployment that signs in by group would never let its one
      // operator approve their own destructive plan.
      if (groups.size > 0) {
        for (const p of await this.listPeople()) {
          if (p.subject !== self && p.groups.some((g) => groups.has(g))) people.add(p.subject);
        }
      }
      return people.size;
    },

    async mayList(actor) {
      if (!enforcing) return actor.kind !== "anonymous";
      if (actor.kind === "system") return true;
      const principal = await principalOf(actor);
      if (principal === null) return false;
      return relevant(principal, await loadBindings()).some((b) => b.role !== "household");
    },

    async canViewHousehold(actor) {
      if (!enforcing) return actor.kind !== "anonymous";
      if (actor.kind !== "operator") return false;
      const principal = await principalOf(actor);
      if (principal === null) return false;
      return relevant(principal, await loadBindings()).length > 0;
    },

    async householdOnly(actor) {
      if (!enforcing || actor.kind !== "operator") return false;
      const principal = await principalOf(actor);
      if (principal === null) return false;
      const mine = relevant(principal, await loadBindings());
      return mine.length > 0 && mine.every((b) => b.role === "household");
    },

    listBindings: loadBindings,

    async addBinding(by, input) {
      validateInput(input);
      const n = normalize(input);
      const record: BindingRecord = {
        id: newId("authz-binding"),
        version: 1,
        createdAt: clock(),
        principal: n.principal,
        role: n.role,
        scope: n.scope,
        createdBy: by,
        createdAtIso: clock().toISOString(),
      };
      await store.put("authz-binding", record);
      invalidate();
      return toBinding(record);
    },

    async updateBinding(id, input) {
      validateInput(input);
      const n = normalize(input);
      const cur = await store.get<BindingRecord>("authz-binding", id);
      if (!cur) throw new GateError("not-found", "that binding does not exist");
      if (cur.role === "owner" && n.role !== "owner") {
        invalidate();
        if (ownerCountExcluding(await loadBindings(), id) === 0) throw lastOwner();
      }
      const next: BindingRecord = {
        ...cur,
        version: cur.version + 1,
        principal: n.principal,
        role: n.role,
        scope: n.scope,
      };
      await store.compareAndSet("authz-binding", id, cur.version, next);
      invalidate();
      return toBinding(next);
    },

    async removeBinding(id) {
      const cur = await store.get<BindingRecord>("authz-binding", id);
      if (!cur) throw new GateError("not-found", "that binding does not exist");
      invalidate();
      if (cur.role === "owner" && ownerCountExcluding(await loadBindings(), id) === 0) {
        throw lastOwner();
      }
      // The store has no delete: a removed binding is a tombstone that loads as nothing.
      await store.compareAndSet("authz-binding", id, cur.version, {
        ...cur,
        version: cur.version + 1,
        removed: true,
        role: "viewer",
        scope: [],
        principal: { kind: "user", id: "" },
      });
      invalidate();
    },

    async seedOwners(operator) {
      invalidate();
      const all = await loadBindings();
      if (all.some((b) => b.role === "owner")) return 0;
      let n = 0;
      for (const subject of operator.subjects) {
        await this.addBinding("seed", {
          principal: { kind: "user", id: subject },
          role: "owner",
          scope: "all",
        });
        n++;
      }
      for (const group of operator.groups) {
        await this.addBinding("seed", {
          principal: { kind: "group", id: group },
          role: "owner",
          scope: "all",
        });
        n++;
      }
      return n;
    },

    async seedBindings(bindings) {
      invalidate();
      const all = await loadBindings();
      let n = 0;
      for (const b of bindings) {
        validateInput(b);
        const same = all.some(
          (x) =>
            x.createdBy === "seed-file" &&
            x.principal.kind === b.principal.kind &&
            x.principal.id === b.principal.id &&
            x.role === b.role &&
            JSON.stringify(x.scope) === JSON.stringify(b.scope),
        );
        if (same) continue;
        await this.addBinding("seed-file", b);
        n++;
      }
      return n;
    },

    async admits(identity) {
      if (!enforcing) return false;
      const all = await loadBindings();
      return all.some(
        (b) =>
          (b.principal.kind === "user" && b.principal.id === identity.subject) ||
          (b.principal.kind === "group" && identity.groups.includes(b.principal.id)),
      );
    },

    async rememberPerson(identity) {
      const id = `person:${identity.subject}`;
      const cur = await store.get<PersonRecord>("authz-person", id);
      const rec: PersonRecord = {
        id,
        version: (cur?.version ?? 0) + 1,
        createdAt: cur?.createdAt ?? clock(),
        subject: identity.subject,
        displayName: identity.displayName,
        groups: [...identity.groups],
        lastSeenAt: clock().toISOString(),
      };
      if (cur) await store.compareAndSet("authz-person", id, cur.version, rec);
      else await store.put("authz-person", rec);
    },

    async listPeople() {
      const out: PersonView[] = [];
      let cursor: string | undefined;
      do {
        const page = await store.query<PersonRecord>(
          "authz-person",
          {},
          cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
        );
        out.push(
          ...page.items.map((r) => ({
            subject: r.subject,
            displayName: r.displayName,
            groups: r.groups,
            lastSeenAt: r.lastSeenAt,
          })),
        );
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return out;
    },

    async checkAccess(input) {
      const { principal: p } = input;
      let principal: AuthzPrincipal;
      if (p.kind === "agent") {
        principal = { kind: "agent", id: p.id, tier: input.tier ?? (await tierOf(p.id)) };
      } else if (p.kind === "group") {
        principal = { kind: "user", id: `group-check:${p.id}`, groups: [p.id] };
      } else {
        principal = { kind: "user", id: p.id, groups: await groupsOf(p.id) };
      }
      const d = await decide(principal, input.action, input.resource, input.context ?? {});
      return { ...d, principal: p, action: input.action, resource: input.resource };
    },

    status() {
      return {
        engine: caps.engine,
        enforcing,
        policySources: caps.policySources,
        validation: port.validate(),
      };
    },
  };
};
