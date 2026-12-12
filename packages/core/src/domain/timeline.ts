// The unified change timeline, pure part (spec 043): event ordering, the opaque cursor, entity
// keys and filter errors. No I/O. Events are read models; none is stored (ADR-0011).
import {
  ENTITY_KEY_RE,
  type EntityKey,
  type ErrorCode,
  TIMELINE_KINDS,
  type TimelineEventView,
  type TimelineKind,
} from "@infra-plane/contracts";

export type { EntityKey, TimelineKind };
export { TIMELINE_KINDS };

/** One event as the sources produce it and the service serves it. */
export type TimelineEvent = TimelineEventView;

/** The position of an event in the newest-first order; the cursor holds the last one served. */
export interface TimelinePosition {
  readonly at: string;
  readonly id: string;
}

/** The two registry codes a timeline request can fail with. */
export type TimelineErrorCode = Extract<
  ErrorCode,
  "timeline.invalid_filter" | "timeline.invalid_cursor"
>;

/** A refused timeline request; the API maps `code` to the registry (400). */
export class TimelineError extends Error {
  readonly code: TimelineErrorCode;
  constructor(code: TimelineErrorCode, message: string) {
    super(message);
    this.name = "TimelineError";
    this.code = code;
  }
}

export const isTimelineError = (e: unknown): e is TimelineError => e instanceof TimelineError;

const ms = (at: string): number => Date.parse(at);

const cmpId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Newest first: `at` descending, then `id` descending. Negative when `a` comes first. */
export const compareNewestFirst = (a: TimelinePosition, b: TimelinePosition): number =>
  ms(b.at) - ms(a.at) || cmpId(b.id, a.id);

/** True when `event` sorts strictly after `position` in the newest-first order (older). */
export const isBefore = (event: TimelinePosition, position: TimelinePosition): boolean =>
  compareNewestFirst(event, position) > 0;

/** Merges lists into one newest-first list, at most `limit` long. Inputs need not be sorted. */
export const mergeNewestFirst = (
  lists: readonly (readonly TimelineEvent[])[],
  limit: number,
): TimelineEvent[] => {
  const seen = new Set<string>();
  const all: TimelineEvent[] = [];
  for (const list of lists) {
    for (const e of list) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      all.push(e);
    }
  }
  return all.sort(compareNewestFirst).slice(0, limit);
};

export const encodeCursor = (position: TimelinePosition): string =>
  Buffer.from(JSON.stringify({ at: position.at, id: position.id }), "utf8").toString("base64url");

/** The position a cursor holds, or null when it does not decode. */
export const decodeCursor = (cursor: string): TimelinePosition | null => {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    const v: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (v === null || typeof v !== "object") return null;
    const { at, id } = v as { at?: unknown; id?: unknown };
    if (typeof at !== "string" || typeof id !== "string" || id === "") return null;
    if (Number.isNaN(ms(at))) return null;
    return { at, id };
  } catch {
    return null;
  }
};

/** An entity key (`vm:`, `node:`, `service:`, `stack:`, `workload:`, `share:` or `engine:` form); null for anything else. */
export const parseEntityKey = (s: string): EntityKey | null =>
  ENTITY_KEY_RE.test(s) ? (s as EntityKey) : null;

export const entityKeyOfVm = (vmid: number): EntityKey => `vm:${vmid}` as EntityKey;

/** The kind of an entity key: vm, node, service, stack, workload or share. */
export const entityKindOf = (
  key: EntityKey,
): "vm" | "node" | "service" | "stack" | "workload" | "share" | "engine" =>
  key.slice(0, key.indexOf(":")) as "vm" | "node" | "service";

export const isTimelineKind = (v: unknown): v is TimelineKind =>
  (TIMELINE_KINDS as readonly unknown[]).includes(v);
