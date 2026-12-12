// The network reads (spec 074, FR-007): list_routes and list_dns_records serve the bodies of
// GET /api/network/routes and /records. They exist only when a proxy or DNS instance is
// configured, so otherwise they are left out of every tool set (ADR-0022 point 4). Changes go
// through plan_change (route.sync, dns.sync) and an operator's approval; an agent can plan, never
// apply.
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const REQUIRES = { port: "network", feature: "configured" } as const;
const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

const networkOf = (services: OperationServices) => {
  if (!services.network) {
    throw refusalOf(
      new GateError("unsupported", "Proxy routes and DNS records are not configured."),
    );
  }
  return services.network;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const listRoutes = defineOperation({
  id: "list_routes",
  description:
    "Lists the proxy routes declared in the repository against the route files live on each proxy: " +
    "per route its state (in-sync, changed, missing, extra, unresolved, unknown), the declared " +
    "and live text and the file name; and per proxy instance whether it was read, the error word " +
    "(unreachable, auth, timeout, refused, conflict, unparseable) and the declarations revision. " +
    "`proxy` keeps one instance. Propose a sync with plan_change (route.sync, params {proxy}); " +
    "an operator approves and applies it.",
  input: z.object({
    proxy: z.string().min(1).optional().describe("Only this proxy instance."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ proxy: a.proxy ?? null }) },
  evidence: { target: (a) => (a.proxy ? `routes of ${a.proxy}` : "routes") },
  run: async ({ services }, { proxy }) =>
    gated(async () => ({ ...(await networkOf(services).routes(proxy)) })),
});

export const listDnsRecords = defineOperation({
  id: "list_dns_records",
  description:
    "Lists the DNS records declared in the repository against the records live on each DNS " +
    "instance: per record its type, state (in-sync, changed, missing, extra, unmanaged, conflict, " +
    "unknown), the declared and live value; and per instance whether it was read, the error word " +
    "and the declarations revision. Unmanaged records are listed and never touched. `dns` keeps " +
    "one instance. Propose a sync with plan_change (dns.sync, params {dns}); an operator approves " +
    "and applies it.",
  input: z.object({
    dns: z.string().min(1).optional().describe("Only this DNS instance."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ dns: a.dns ?? null }) },
  evidence: { target: (a) => (a.dns ? `DNS records of ${a.dns}` : "DNS records") },
  run: async ({ services }, { dns }) =>
    gated(async () => ({ ...(await networkOf(services).records(dns)) })),
});
