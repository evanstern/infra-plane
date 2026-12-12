// The Traefik dynamic-configuration text of one route (research R1): a header comment that marks
// the file as ours, one router and one service, named `<prefix><route>`. Strings are written as
// JSON strings, which are valid YAML scalars, so no value can break out of its line. The output
// is deterministic: the same route gives the same bytes.
import type { ResolvedRoute } from "@infra-plane/core";

export const HEADER = "# managed by infra-plane";

const q = (s: string): string => JSON.stringify(s);
const list = (xs: readonly string[]): string => `[${xs.map(q).join(", ")}]`;

/** `Host(\`a\`) || HostRegexp(...)` for the route's hosts. A leading `*.` becomes a regexp. */
const hostRule = (hosts: readonly string[]): string =>
  hosts
    .map((h) =>
      h.startsWith("*.")
        ? `HostRegexp(\`^[^.]+\\.${h.slice(2).replace(/[.]/g, "\\.")}$\`)`
        : `Host(\`${h}\`)`,
    )
    .join(" || ");

export const ruleOf = (r: Pick<ResolvedRoute, "hosts" | "path">): string => {
  const hosts = hostRule(r.hosts);
  if (r.path === null) return hosts;
  const wrapped = r.hosts.length > 1 ? `(${hosts})` : hosts;
  return `${wrapped} && PathPrefix(\`${r.path}\`)`;
};

export const fileNameOf = (prefix: string, name: string): string => `${prefix}${name}.yml`;

export const renderRoute = (prefix: string, r: ResolvedRoute): string => {
  const id = `${prefix}${r.name}`;
  const lines = [
    HEADER,
    "http:",
    "  routers:",
    `    ${id}:`,
    `      rule: ${q(ruleOf(r))}`,
    `      service: ${q(id)}`,
  ];
  if (r.entryPoints.length > 0) lines.push(`      entryPoints: ${list(r.entryPoints)}`);
  if (r.middlewares.length > 0) lines.push(`      middlewares: ${list(r.middlewares)}`);
  if (r.tls === true) lines.push("      tls: {}");
  else if (typeof r.tls === "string") lines.push(`      tls:\n        certResolver: ${q(r.tls)}`);
  lines.push(
    "  services:",
    `    ${id}:`,
    "      loadBalancer:",
    "        servers:",
    `          - url: ${q(r.target)}`,
  );
  return `${lines.join("\n")}\n`;
};
