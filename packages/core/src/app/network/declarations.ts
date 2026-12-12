// The network-declarations reader (spec 074, FR-002): a strict reader for the repository file that
// declares `routes[]` and `records[]`, YAML or JSON, and the resolution of a route's target (R6).
// Every error names the file, the entry and the rule, and never echoes a value that is not part of
// the declaration. Reading the file itself (a path, or the iac-dir root) is the caller's job.
import {
  type DeclarationsFile,
  declarationsFileSchema,
  type RecordDeclaration,
  type RouteDeclaration,
} from "@infra-plane/contracts";
import { parse as parseYaml } from "yaml";
import type { ResolvedRoute } from "../../ports/proxy-routes.js";

export class DeclarationsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeclarationsError";
  }
}

const SECTIONS = ["routes", "records"];

/** Reads and validates the declarations text. Throws DeclarationsError naming file, entry, rule. */
export const parseDeclarations = (text: string, file: string): DeclarationsFile => {
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (e) {
    const line = (e as { linePos?: readonly { line: number }[] }).linePos?.[0]?.line;
    throw new DeclarationsError(
      `${file}${line === undefined ? "" : `:${line}`}: the file is neither valid YAML nor valid JSON`,
    );
  }
  if (raw === null || raw === undefined) raw = {};
  const parsed = declarationsFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path ?? [];
    const section = path[0];
    const index = path[1];
    let where = "the file";
    if (typeof section === "string" && SECTIONS.includes(section) && typeof index === "number") {
      const entry = (raw as Record<string, unknown>)[section];
      const name = Array.isArray(entry)
        ? (entry[index] as { name?: unknown } | undefined)?.name
        : undefined;
      where = `${section}[${index}]${typeof name === "string" ? ` (${name})` : ""}`;
    } else if (typeof section === "string") {
      where = section;
    }
    const rest = path.slice(typeof index === "number" ? 2 : 1).join(".");
    throw new DeclarationsError(
      `${file}: ${where}${rest === "" ? "" : ` ${rest}`}: ${issue?.message ?? "is not valid"}`,
    );
  }
  const f = parsed.data;
  const seenRoutes = new Map<string, number>();
  f.routes.forEach((r, i) => {
    const key = `${r.proxy}/${r.name}`;
    const first = seenRoutes.get(key);
    if (first !== undefined) {
      throw new DeclarationsError(
        `${file}: routes[${i}] (${r.name}) and routes[${first}] (${r.name}) render to the same file name on proxy ${r.proxy}`,
      );
    }
    seenRoutes.set(key, i);
  });
  const seenRecords = new Map<string, number>();
  f.records.forEach((r, i) => {
    const key = `${r.dns}/${r.name}/${r.type}`;
    const first = seenRecords.get(key);
    if (first !== undefined) {
      throw new DeclarationsError(
        `${file}: records[${i}] (${r.name} ${r.type}) repeats records[${first}] on ${r.dns}`,
      );
    }
    seenRecords.set(key, i);
  });
  return f;
};

/** Checks that every declaration names a configured instance; throws DeclarationsError. */
export const checkInstances = (
  f: DeclarationsFile,
  file: string,
  proxies: readonly string[],
  dns: readonly string[],
): void => {
  f.routes.forEach((r, i) => {
    if (!proxies.includes(r.proxy)) {
      throw new DeclarationsError(
        `${file}: routes[${i}] (${r.name}) proxy: no proxy instance "${r.proxy}" is configured`,
      );
    }
  });
  f.records.forEach((r, i) => {
    if (!dns.includes(r.dns)) {
      throw new DeclarationsError(
        `${file}: records[${i}] (${r.name} ${r.type}) dns: no DNS instance "${r.dns}" is configured`,
      );
    }
  });
};

/** What target resolution needs of the rest of the app (R6). */
export interface TargetResolver {
  /** The runtime host a catalog service is placed on; null when it has no host placement. */
  placementHost(service: string): Promise<string | null>;
  /** The address a host answers on; null when none is known. */
  addressOf(host: string): string | null;
}

export type RouteResolution =
  | { readonly route: RouteDeclaration; readonly resolved: ResolvedRoute }
  | { readonly route: RouteDeclaration; readonly resolved: null; readonly detail: string };

const unresolved = (route: RouteDeclaration, detail: string): RouteResolution => ({
  route,
  resolved: null,
  detail,
});

/**
 * Resolves one route's target to a URL. A URL is used as written (http or https). `service:<name>`
 * and `stack:<host>/<stack>` need the route's `port`: the runtime port does not publish one, so it
 * is declared (spec 074 D2). A target that cannot be resolved is `unresolved` for that route only.
 */
export const resolveRoute = async (
  route: RouteDeclaration,
  resolver: TargetResolver,
): Promise<RouteResolution> => {
  const base = {
    name: route.name,
    hosts: route.hosts,
    path: route.path,
    entryPoints: route.entryPoints,
    middlewares: route.middlewares,
    tls: route.tls,
  };
  const target = route.target;
  if (/^https?:\/\//.test(target)) {
    try {
      const u = new URL(target);
      if (u.username !== "" || u.password !== "") {
        return unresolved(route, "the target URL must not carry credentials");
      }
    } catch {
      return unresolved(route, "the target is not a valid URL");
    }
    return { route, resolved: { ...base, target } };
  }
  let host: string | null = null;
  if (target.startsWith("service:")) {
    const name = target.slice("service:".length);
    host = await resolver.placementHost(name);
    if (host === null) return unresolved(route, `service ${name} has no host placement`);
  } else if (target.startsWith("stack:")) {
    const m = /^stack:([^/\s]+)\/([^/\s]+)$/.exec(target);
    if (!m) return unresolved(route, "a stack target is stack:<host>/<stack>");
    host = m[1] ?? null;
  } else {
    return unresolved(route, "a target is a URL, service:<name> or stack:<host>/<stack>");
  }
  if (route.port === null) {
    return unresolved(
      route,
      `${target} needs the route's port, which the runtime does not publish`,
    );
  }
  const address = resolver.addressOf(host ?? "");
  if (address === null) return unresolved(route, `no address is known for host ${host}`);
  const bracketed = address.includes(":") ? `[${address}]` : address;
  return { route, resolved: { ...base, target: `http://${bracketed}:${route.port}` } };
};

export const recordKey = (r: Pick<RecordDeclaration, "name" | "type">): string =>
  `${r.name} ${r.type}`;
