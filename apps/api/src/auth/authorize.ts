// Authorization of /api requests (ADR-0100, spec 113 D9): after the session and CSRF checks, ask
// the authorization service whether this person may do this. Which action and which resource is
// decided from the method and path (and the body of a write); plan routes are decided in the gate,
// which knows the plan; the lists that name entities pass here and are cut to scope by the route.
// With the `legacy` engine the service does not enforce and this middleware is a pass-through.
import {
  type Allow,
  type AuthzAction,
  ESTATE_RESOURCE,
  HOUSEHOLD_RESOURCE,
  planResourceKey,
  resourceKeyOfInput,
  SETTINGS_RESOURCE,
} from "@infra-plane/core";
import type { Context, MiddlewareHandler } from "hono";
import type { ApiEnv } from "../env.js";
import { sendError } from "../errors.js";
import { operatorActor } from "./session.js";

/** Pages under Settings: every method needs `settings.manage` (owner). */
const SETTINGS_ALL = [
  /^\/agent-keys(\/|$)/,
  /^\/authz(\/|$)/,
  /^\/credentials(\/|$)/,
  /^\/mcp-upstreams(\/|$)/,
  /^\/mcp-bundles(\/|$)/,
  /^\/gateway-callers(\/|$)/,
  /^\/host-access(\/|$)/,
  /^\/models(\/|$)/,
  /^\/wikis(\/|$)/,
  /^\/audit-export(\/|$)/,
  /^\/realm(\/|$)/,
  /^\/plugins(\/|$)/,
];
/** Settings that other pages read: only a write needs `settings.manage`. */
const SETTINGS_WRITES = [
  /^\/backup-skip(\/|$)/,
  /^\/expiry\/windows$/,
  /^\/alerts\/(settings|notifiers)(\/|$)/,
  /^\/agents\/runtimes(\/|$)/,
  /^\/storage\/instances(\/|$)/,
  /^\/logs\/store$/,
];
/** Lists a scoped person may read; the route cuts them to scope. */
const LISTS = [
  /^\/inventory(\/events)?$/,
  /^\/inbox(\/quiet)?$/,
  /^\/timeline$/,
  /^\/audit(\/export)?$/,
  /^\/runbooks\/runs$/,
  /^\/agents\/runs$/,
  /^\/runtime\/hosts$/,
  /^\/services$/,
  /^\/plans$/,
  /^\/discovery\/devices$/,
];

const stripApi = (path: string): string => path.replace(/^\/api(?=\/|$)/, "");
const decode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The entity a request path names, or null. */
export const resourceOfPath = (path: string, query: URLSearchParams): string | null => {
  let m = /^\/vms\/(\d+)(\/|$)/.exec(path);
  if (m?.[1]) return `vm:${m[1]}`;
  m = /^\/nodes\/([^/]+)(\/|$)/.exec(path);
  if (m?.[1]) return `node:${decode(m[1])}`;
  m = /^\/runtime\/hosts\/([^/]+)\/stacks\/([^/]+)/.exec(path);
  if (m?.[1] && m[2]) return `stack:${decode(m[1])}/${decode(m[2])}`;
  m = /^\/runtime\/hosts\/([^/]+)\/workloads\/([^/]+)/.exec(path);
  if (m?.[1] && m[2]) return `workload:${decode(m[1])}/${decode(m[2])}`;
  m = /^\/runtime\/hosts\/([^/]+)/.exec(path);
  if (m?.[1]) return `host:${decode(m[1])}`;
  m = /^\/discovery\/devices\/([^/]+)/.exec(path);
  if (m?.[1]) return `device:${decode(m[1])}`;
  m = /^\/services\/([^/]+)/.exec(path);
  if (m?.[1]) return `service:${decode(m[1])}`;
  m = /^\/health\/entities\/(.+)$/.exec(path);
  if (m?.[1]) return decode(m[1]);
  const entity = query.get("entity");
  // Spec 130: a learned detector's baseline names its entity in the query (the route checks it
  // is the detector's own), so a scoped person reads only the detectors on entities in scope.
  if (
    entity &&
    /^[a-z]+:.+/.test(entity) &&
    /^\/(dependencies|blast-radius|alerts\/detectors\/[^/]+\/baseline)$/.test(path)
  )
    return entity;
  // The knowledge graph names its entity as `focus`; without one it is an estate-wide read (spec 132).
  const focus = query.get("focus");
  if (focus && /^[a-z]+:.+/.test(focus) && path === "/knowledge-graph") return focus;
  return null;
};

/** The service's `read` answer for one entity key, bound to the signed-in person. */
export const allowOf =
  (c: Context<ApiEnv>): Allow =>
  (key) => {
    const { authz } = c.get("services");
    if (!authz) return Promise.resolve(true);
    return authz.canRead(operatorActor(c.get("session")), key ?? ESTATE_RESOURCE);
  };

export const requireAuthorization = (): MiddlewareHandler<ApiEnv> => async (c, next) => {
  const { authz } = c.get("services");
  if (!authz?.enforcing) return next();
  const path = stripApi(c.req.path);
  if (path === "/authz/me") return next();
  const method = c.req.method;
  const read = method === "GET" || method === "HEAD";
  const actor = operatorActor(c.get("session"));

  let action: AuthzAction;
  let resource: string;
  let listOnly = false;
  if (read && path === "/household/status") {
    // The household status page (ADR-0126): the household role, or anyone who holds a binding.
    if (await authz.canViewHousehold(actor)) return next();
    action = "read";
    resource = HOUSEHOLD_RESOURCE;
  } else if (
    SETTINGS_ALL.some((re) => re.test(path)) ||
    (!read && SETTINGS_WRITES.some((re) => re.test(path)))
  ) {
    action = "settings.manage";
    resource = SETTINGS_RESOURCE;
  } else if (/^\/plans(\/|$)/.test(path)) {
    if (!read) return next(); // propose, approve, reject and apply are decided in the gate
    const m = /^\/plans\/([^/]+)/.exec(path);
    if (m?.[1]) {
      try {
        action = "read";
        resource = planResourceKey(await c.get("services").gate.getPlan(decode(m[1])));
      } catch {
        return next(); // an unknown plan is the route's own 404
      }
    } else {
      action = "read";
      resource = ESTATE_RESOURCE;
      listOnly = true;
    }
  } else if (read && LISTS.some((re) => re.test(path))) {
    action = "read";
    resource = ESTATE_RESOURCE;
    listOnly = true;
  } else {
    const named = resourceOfPath(path, new URL(c.req.url).searchParams);
    if (read) {
      action = "read";
      resource = named ?? ESTATE_RESOURCE;
    } else {
      action = "change";
      let fromBody = ESTATE_RESOURCE;
      if (named === null) {
        try {
          fromBody = resourceKeyOfInput(JSON.parse(await c.req.text()));
        } catch {
          fromBody = ESTATE_RESOURCE;
        }
      }
      resource = named ?? fromBody;
    }
  }

  if (listOnly && (await authz.mayList(actor))) return next();
  const d = await authz.check(actor, action, resource, { effect: read ? "read" : "change" });
  if (d.decision === "allow") return next();
  const err = await authz.denied(actor, action, resource, d, {
    surface: "ui",
    tool: `${method} ${path}`,
  });
  return sendError(c, "authz.denied", err.message, err.details);
};
