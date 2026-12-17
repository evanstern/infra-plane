// The timeline's filters, as the address carries them (spec 043). The address is the state:
// Back restores the previous filters. A window preset is `window=1h|24h|7d|all`; 7d is the
// default and is left out of the address. An explicit `from` or `to` is honoured as given.
import { TIMELINE_KINDS, type TimelineKind } from "@infra-plane/contracts";

export const WINDOWS = [
  { id: "1h", label: "Last hour", ms: 3_600_000 },
  { id: "24h", label: "Last 24 hours", ms: 86_400_000 },
  { id: "7d", label: "Last 7 days", ms: 7 * 86_400_000 },
  { id: "all", label: "All time", ms: null },
] as const;
export type WindowId = (typeof WINDOWS)[number]["id"];
export const DEFAULT_WINDOW: WindowId = "7d";

export interface TimelineFilters {
  window: WindowId;
  from: string;
  to: string;
  entity: string;
  kinds: TimelineKind[];
  actor: string;
  /** The text search (spec 099 D6). */
  q: string;
}

const isWindow = (v: string | null): v is WindowId => WINDOWS.some((w) => w.id === v);

export function filtersFromParams(params: URLSearchParams): TimelineFilters {
  const w = params.get("window");
  const kinds = params
    .getAll("kind")
    .flatMap((k) => k.split(","))
    .filter((k): k is TimelineKind => (TIMELINE_KINDS as readonly string[]).includes(k));
  return {
    window: isWindow(w) ? w : DEFAULT_WINDOW,
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
    entity: params.get("entity") ?? "",
    kinds: [...new Set(kinds)],
    actor: params.get("actor") ?? "",
    q: params.get("q") ?? "",
  };
}

export function filtersToParams(f: TimelineFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.window !== DEFAULT_WINDOW) p.set("window", f.window);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.entity) p.set("entity", f.entity);
  for (const k of f.kinds) p.append("kind", k);
  if (f.actor) p.set("actor", f.actor);
  if (f.q) p.set("q", f.q);
  return p;
}

/** True when anything differs from the default view. */
export const hasFilters = (f: TimelineFilters): boolean => filtersToParams(f).size > 0;

export interface TimelineRequest {
  from?: string;
  to?: string;
  entity?: string;
  kind?: string[];
  actor?: string;
  q?: string;
  /** `plan` on the Timeline page: a plan is one entry (spec 145). Not on an entity's Changes tab. */
  group?: "plan";
  cursor?: string | null;
}

/** The API request for a set of filters. `entity` overrides the address (a fixed entity). */
export function requestFromFilters(
  f: TimelineFilters,
  nowMs: number,
  fixedEntity?: string,
): TimelineRequest {
  const preset = WINDOWS.find((w) => w.id === f.window);
  const from = f.from || (preset?.ms ? new Date(nowMs - preset.ms).toISOString() : "");
  const entity = fixedEntity ?? f.entity;
  return {
    ...(from ? { from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(entity ? { entity } : {}),
    ...(f.kinds.length > 0 ? { kind: f.kinds } : {}),
    ...(f.actor ? { actor: f.actor } : {}),
    ...(f.q.trim() ? { q: f.q.trim() } : {}),
    ...(fixedEntity === undefined ? { group: "plan" as const } : {}),
  };
}
