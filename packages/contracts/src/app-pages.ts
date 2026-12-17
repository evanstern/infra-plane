// The pages the web app serves (spec 095). One list, shared by the assistant's navigate intent
// (core refuses an address no page serves) and checked against `apps/web/app/routes.ts` by a web
// test, so it cannot drift. Patterns use `:param` segments; a `:tab` segment accepts the shape of
// a tab and the tab registry (`lib/entity-tabs.ts`) is not duplicated here.

export const APP_PAGE_PATTERNS: readonly string[] = [
  "/",
  "/inbox",
  "/inbox/:item",
  "/estate",
  "/estate/nodes/:node",
  "/estate/nodes/:node/:tab",
  "/provision",
  "/estate/vms/proposals/:id",
  "/estate/vms/:vmid",
  "/estate/vms/:vmid/:tab",
  "/estate/stacks/:stack",
  "/estate/stacks/:stack/:tab",
  "/estate/services/new",
  "/estate/services/:service",
  "/estate/services/:service/:tab",
  "/estate/shares",
  "/estate/shares/:instance",
  "/estate/shares/:instance/:share",
  "/estate/shares/:instance/:share/:tab",
  "/estate/devices",
  "/estate/devices/:key",
  "/estate/engines",
  "/estate/engines/:engine",
  "/estate/engines/:engine/:tab",
  "/estate/reports/storage",
  "/estate/reports/expiry",
  "/estate/map",
  "/estate/reports/backups",
  "/estate/reports/backups/:key",
  "/estate/reports/health",
  "/estate/reports/drift",
  "/estate/reports/hygiene",
  "/estate/reports/logs",
  "/secrets",
  "/updates",
  "/agents",
  "/agents/runs/:id",
  "/agents/reports/:id",
  "/agents/runbooks/:id",
  "/retrospective/:id",
  "/settings",
  "/plans",
  "/plans/:id",
  "/ask",
  "/ask/:id",
  "/conversations",
  "/timeline",
  "/incidents/:id",
  "/audit",
  "/agent-keys",
  "/memory",
  "/design",
  "/status",
];

/** The pages with one fixed segment: what `to` is for when no entity is named. */
export const APP_TOP_LEVEL_SECTIONS: readonly string[] = APP_PAGE_PATTERNS.filter(
  (p) => p !== "/" && p.split("/").length === 2 && !p.includes(":"),
);

const segments = (path: string): string[] => path.split("/").slice(1);

/** Static segments rank above params, so a pattern with fewer params wins. */
const paramCount = (pattern: string): number =>
  segments(pattern).filter((s) => s[0] === ":").length;

/**
 * The pattern a path matches, or null when no page serves it. The query string and hash are
 * ignored, a trailing slash is tolerated, and a param matches one non-empty segment.
 */
export function matchAppPage(path: string): string | null {
  const bare = (path.split(/[?#]/, 1)[0] ?? "").replace(/(.)\/$/, "$1");
  if (!bare.startsWith("/") || bare.startsWith("//")) return null;
  const parts = segments(bare);
  let best: string | null = null;
  for (const pattern of APP_PAGE_PATTERNS) {
    const want = segments(pattern);
    if (want.length !== parts.length) continue;
    const ok = want.every((w, i) => (w[0] === ":" ? parts[i] !== "" : w === parts[i]));
    if (ok && (best === null || paramCount(pattern) < paramCount(best))) best = pattern;
  }
  return best;
}

/** The entity kinds that have a page, for the navigate intent's `entity` form. */
export const NAVIGABLE_ENTITY_KINDS = [
  "vm",
  "node",
  "stack",
  "service",
  "share",
  "engine",
  "plan",
  "incident",
  "conversation",
  "inbox",
  "agent-run",
  "agent-report",
  "runbook",
] as const;
export type NavigableEntityKind = (typeof NAVIGABLE_ENTITY_KINDS)[number];

/** Where each kind's page lives; `key` fills the first `:param`s. */
const ENTITY_BASE: Record<NavigableEntityKind, string> = {
  vm: "/estate/vms",
  node: "/estate/nodes",
  stack: "/estate/stacks",
  service: "/estate/services",
  share: "/estate/shares",
  engine: "/estate/engines",
  plan: "/plans",
  incident: "/incidents",
  conversation: "/ask",
  inbox: "/inbox",
  "agent-run": "/agents/runs",
  "agent-report": "/agents/reports",
  runbook: "/agents/runbooks",
};

/** A share's key is `<instance>/<share>`: two segments. Every other kind has one. */
const KEY_SEGMENTS: Partial<Record<NavigableEntityKind, number>> = { share: 2 };

/**
 * The path of an entity's page, or null when no page serves it (an empty or multi-segment key, a
 * tab on a kind without tabs). The browser is sent this path, never one the model composed.
 */
export function entityPagePath(
  kind: NavigableEntityKind,
  key: string,
  tab?: string | undefined,
): string | null {
  const keyParts = key.split("/");
  if (keyParts.length !== (KEY_SEGMENTS[kind] ?? 1) || keyParts.some((p) => p === "")) return null;
  if (tab !== undefined && (tab === "" || tab.includes("/"))) return null;
  const path =
    `${ENTITY_BASE[kind]}/${keyParts.map(encodeURIComponent).join("/")}` +
    (tab === undefined ? "" : `/${encodeURIComponent(tab)}`);
  return matchAppPage(path) === null ? null : path;
}
