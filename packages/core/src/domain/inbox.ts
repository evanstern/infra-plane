// The Inbox's pure rules (spec 034): items, ranking, the fact fingerprint and dispositions.
// No I/O and no clock; callers pass `now`.
import { createHash } from "node:crypto";
import {
  type ChartPayload,
  type DriftEvidenceKind,
  INBOX_GROUPS,
  type InboxGroupView,
} from "@infra-plane/contracts";
import type { StoredRecord } from "../ports/record-store.js";
import type { Actor } from "./audit.js";
import { canonicalJson } from "./audit.js";
import { GateError } from "./plan.js";

export { INBOX_GROUPS };
export type InboxGroup = InboxGroupView;

/** A state pill by its family and state, as the web's state table names them. */
export interface InboxPill {
  readonly family: string;
  readonly state: string;
}

export interface InboxEntity {
  readonly kind: string;
  readonly id: string;
  readonly name: string;
  readonly href: string;
}

export interface EvidenceRow {
  readonly fact: string;
  /** Where the fact came from, for example "backups: archive-example-01". */
  readonly source: string;
  readonly at: Date;
  /** The fact is past its freshness limit (its source could not be read). */
  readonly stale: boolean;
  /** `drift.detected` only (spec 073): which kind of evidence the row is. */
  readonly kind?: DriftEvidenceKind;
}

export interface InboxLink {
  readonly label: string;
  readonly href: string;
}

/** What an item shows beneath its facts: a chart of the data it rests on (spec 060). */
export type InboxBody = { readonly kind: "chart"; readonly chart: ChartPayload };

export interface InboxItem {
  /** `<kind>:<subject>` (D3). */
  readonly id: string;
  readonly kind: string;
  readonly group: InboxGroup;
  readonly pill: InboxPill;
  readonly title: string;
  readonly entity: InboxEntity;
  /** When the fact began; null when no time for it is known. */
  readonly since: Date | null;
  /** What the time means: waiting, firing, left, past the limit. */
  readonly sinceWord: string;
  readonly deadline: Date | null;
  readonly rankReason: string;
  /** Hash of the facts the item rests on (D3). */
  readonly fingerprint: string;
  readonly action: InboxLink;
  readonly secondary: InboxLink | null;
  readonly evidence: readonly EvidenceRow[];
  readonly report: InboxLink;
  /** What the product cannot do yet, if anything. */
  readonly note: string | null;
  /** The item's body, for a kind that has one; absent for the others. */
  readonly body?: InboxBody;
}

export type DispositionKind = "snooze" | "dismiss" | "cleared";

/**
 * The record of a snooze, dismissal or undo (D4). `id` is the item id. Timestamps other than
 * `createdAt` are ISO strings, because stores revive only `createdAt` as a Date.
 */
export interface Disposition extends StoredRecord {
  readonly id: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly itemId: string;
  readonly kind: DispositionKind;
  readonly reason: string;
  /** The end of a snooze; null otherwise. */
  readonly until: string | null;
  readonly fingerprint: string;
  readonly actor: Actor;
  readonly at: string;
}

/** A disposition that is in force now. */
export interface ActiveDisposition {
  readonly kind: "snooze" | "dismiss";
  readonly reason: string;
  readonly until: Date | null;
  readonly at: Date;
  readonly actor: Actor;
}

export interface HiddenItem {
  readonly item: InboxItem;
  readonly disposition: ActiveDisposition;
}

export type InboxCounts = { readonly total: number } & Readonly<Record<InboxGroup, number>>;

export const MAX_REASON = 500;
export const MAX_SNOOZE_DAYS = 90;
const DAY_MS = 86_400_000;

const groupIndex = (g: InboxGroup): number => INBOX_GROUPS.indexOf(g);

/** Group order, then oldest `since` first (an item with no time last), then id (D6). */
export const rank = (items: readonly InboxItem[]): InboxItem[] =>
  [...items].sort((a, b) => {
    const g = groupIndex(a.group) - groupIndex(b.group);
    if (g !== 0) return g;
    const sa = a.since?.getTime() ?? Number.POSITIVE_INFINITY;
    const sb = b.since?.getTime() ?? Number.POSITIVE_INFINITY;
    if (sa !== sb) return sa < sb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

export const countsOf = (items: readonly InboxItem[]): InboxCounts => {
  const c = { total: items.length, "cannot-wait": 0, "this-week": 0, "when-you-can": 0 };
  for (const i of items) c[i.group]++;
  return c;
};

/** SHA-256 (first 32 hex characters) over the canonical JSON of the facts. */
export const fingerprintOf = (facts: readonly unknown[]): string =>
  createHash("sha256").update(canonicalJson(facts)).digest("hex").slice(0, 32);

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

/** The disposition in force for an item now, or null. */
export const activeDispositionOf = (
  item: InboxItem,
  d: Disposition | undefined,
  now: Date,
): ActiveDisposition | null => {
  if (!d || d.kind === "cleared") return null;
  if (d.kind === "snooze") {
    const until = d.until === null ? null : asDate(d.until);
    if (until === null || until.getTime() <= now.getTime()) return null;
    return { kind: "snooze", reason: d.reason, until, at: asDate(d.at), actor: d.actor };
  }
  // A dismissal lasts while the facts the item rests on are the ones it was dismissed on.
  if (d.fingerprint !== item.fingerprint) return null;
  return { kind: "dismiss", reason: d.reason, until: null, at: asDate(d.at), actor: d.actor };
};

export interface Dispositioned {
  readonly visible: InboxItem[];
  readonly snoozed: HiddenItem[];
  readonly dismissed: HiddenItem[];
}

/** Splits items into those shown, snoozed and dismissed. Order of `items` is kept. */
export const applyDispositions = (
  items: readonly InboxItem[],
  dispositions: readonly Disposition[],
  now: Date,
): Dispositioned => {
  const byItem = new Map(dispositions.map((d) => [d.itemId, d]));
  const out: { visible: InboxItem[]; snoozed: HiddenItem[]; dismissed: HiddenItem[] } = {
    visible: [],
    snoozed: [],
    dismissed: [],
  };
  for (const item of items) {
    const active = activeDispositionOf(item, byItem.get(item.id), now);
    if (active === null) out.visible.push(item);
    else if (active.kind === "snooze") out.snoozed.push({ item, disposition: active });
    else out.dismissed.push({ item, disposition: active });
  }
  return out;
};

/** A reason is 1 to 500 characters after trimming. */
export const validateReason = (v: unknown): string => {
  if (typeof v !== "string") throw new GateError("bad-input", "reason must be text");
  const reason = v.trim();
  if (reason === "") throw new GateError("bad-input", "a reason is required");
  if (reason.length > MAX_REASON) {
    throw new GateError("bad-input", `reason must be at most ${MAX_REASON} characters`);
  }
  return reason;
};

/** A snooze ends in the future and within 90 days. */
export const validateUntil = (v: unknown, now: Date): Date => {
  const until = v instanceof Date ? v : typeof v === "string" ? new Date(v) : null;
  if (until === null || Number.isNaN(until.getTime())) {
    throw new GateError("bad-input", "until must be a time");
  }
  if (until.getTime() <= now.getTime()) {
    throw new GateError("bad-input", "until must be in the future");
  }
  if (until.getTime() > now.getTime() + MAX_SNOOZE_DAYS * DAY_MS) {
    throw new GateError("bad-input", `until must be within ${MAX_SNOOZE_DAYS} days`);
  }
  return until;
};
