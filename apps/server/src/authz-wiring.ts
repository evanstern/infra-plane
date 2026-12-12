// Authorization wiring (ADR-0100, spec 113): builds the authorization service over the engine
// IP_AUTHZ names, and places entities in the inventory tree from the services the server builds
// later (the tree is read through `bind`, so the service can exist before the gate that uses it).
import { createCedarAuthorization } from "@infra-plane/authz-cedar";
import {
  type AuditService,
  type AuthorizationService,
  type CatalogService,
  createAuthorizationService,
  createLegacyAuthorization,
  createParentage,
  type InventoryService,
  type RecordStorePort,
  type RuntimeInventoryService,
} from "@infra-plane/core";
import type { Config } from "./config.js";

/** What the tree is read from; any of it may arrive after the service is built. */
export interface AuthzWorld {
  readonly inventory?: InventoryService | undefined;
  readonly runtime?: RuntimeInventoryService | null | undefined;
  readonly catalog?: (() => CatalogService | undefined) | undefined;
}

export interface BuiltAuthorization {
  readonly service: AuthorizationService;
  /** Hands over the services the tree is read from. Call it once they exist. */
  bind(world: AuthzWorld): void;
  /**
   * Start-up: refuses a policy set that does not validate (naming the policy), then seeds owner
   * bindings from the operator settings and the bindings file. A no-op under `legacy`.
   */
  start(): Promise<{ readonly seededOwners: number; readonly seededBindings: number }>;
}

/** Thrown at start-up when the policy set does not validate; names each policy and its error. */
export class AuthzPolicyError extends Error {
  constructor(readonly problems: readonly { policyId: string; message: string }[]) {
    super(`IP_AUTHZ_POLICY_FILE: ${problems.map((p) => `${p.policyId}: ${p.message}`).join("; ")}`);
    this.name = "AuthzPolicyError";
  }
}

export const buildAuthorization = (
  config: Pick<Config, "authz" | "oidc">,
  deps: { store: RecordStorePort; audit: AuditService; clock: () => Date },
): BuiltAuthorization => {
  const world: { current: AuthzWorld } = { current: {} };
  const port =
    config.authz.engine === "cedar"
      ? createCedarAuthorization({ extraPolicies: config.authz.policies })
      : createLegacyAuthorization();
  const hosts = () =>
    (world.current.runtime?.hosts() ?? []).map((h) => ({
      name: h.name,
      vmid: h.vmid,
      stacks: h.stacks.map((s) => s.name),
    }));
  const parentage = createParentage({
    vms: () =>
      (world.current.inventory?.snapshot().vms ?? []).map((v) => ({
        vmid: v.ref.vmid,
        node: v.ref.node,
      })),
    hosts,
    workloadStack: (host, id) => {
      const runtime = world.current.runtime;
      const h = runtime?.hosts().find((x) => x.name === host);
      for (const s of h?.stacks ?? []) {
        if (runtime?.stack(host, s.name)?.workloads.some((w) => w.id === id)) return s.name;
      }
      return null;
    },
    servicePlacement: async (name) => {
      const entry = await world.current
        .catalog?.()
        ?.get(name)
        .catch(() => null);
      const p = entry?.placement;
      if (!p) return null;
      if ("vmid" in p) return `vm:${p.vmid}`;
      if ("host" in p) return `host:${p.host}`;
      const host = hosts().find((h) => h.stacks.includes(p.stack));
      return host ? `stack:${host.name}/${p.stack}` : null;
    },
  });
  const service = createAuthorizationService({
    store: deps.store,
    port,
    audit: deps.audit,
    clock: deps.clock,
    parentage,
  });
  return {
    service,
    bind: (w) => {
      world.current = w;
    },
    async start() {
      if (!service.enforcing) return { seededOwners: 0, seededBindings: 0 };
      const v = service.status().validation;
      if (!v.ok) throw new AuthzPolicyError(v.errors);
      const seededOwners = await service.seedOwners({
        subjects: config.oidc.operatorSubjects,
        groups: config.oidc.operatorGroup === undefined ? [] : [config.oidc.operatorGroup],
      });
      const seededBindings = await service.seedBindings(config.authz.bindings);
      return { seededOwners, seededBindings };
    },
  };
};
