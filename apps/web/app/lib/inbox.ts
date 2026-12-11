// Pure helpers for the Inbox screens (spec 034): group headings, the "since" line, and the
// checks the snooze and dismiss forms make before they send anything.
import { INBOX_REASON_MAX } from "@infra-plane/contracts";
import { formatDuration } from "@infra-plane/ui/lib/format";
import type { InboxItem } from "~/lib/api";

export const GROUP_LABELS = {
  "cannot-wait": "Cannot wait",
  "this-week": "This week",
  "when-you-can": "When you can",
} as const;

export type InboxGroupId = keyof typeof GROUP_LABELS;

/** A snooze can last at most this long (the contract's limit). */
export const MAX_SNOOZE_DAYS = 90;
const DAY_MS = 86_400_000;

/** The item's route: the id carries colons and may carry slashes, so it is one encoded segment. */
export const inboxItemPath = (id: string): string => `/inbox/${encodeURIComponent(id)}`;

/** "1h 15m waiting", or just the word when the fact has no known start ("never proved"). */
export function sinceText(item: Pick<InboxItem, "since" | "sinceWord">, nowMs: number): string {
  if (item.since === null) return item.sinceWord;
  const seconds = Math.max(0, Math.round((nowMs - new Date(item.since).getTime()) / 1000));
  return `${formatDuration(seconds)} ${item.sinceWord}`;
}

export type FormCheck<T> = { ok: true; value: T } | { ok: false; error: string };

export function checkReason(raw: string): FormCheck<string> {
  const reason = raw.trim();
  if (reason === "") return { ok: false, error: "Give a reason." };
  if (reason.length > INBOX_REASON_MAX) {
    return { ok: false, error: `Keep the reason under ${INBOX_REASON_MAX} characters.` };
  }
  return { ok: true, value: reason };
}

/** A `datetime-local` value (local time, no zone) to an ISO time, within the snooze limits. */
export function checkUntil(raw: string, nowMs: number): FormCheck<string> {
  if (raw.trim() === "") return { ok: false, error: "Choose when the snooze ends." };
  const at = new Date(raw).getTime();
  if (Number.isNaN(at)) return { ok: false, error: "Choose a valid end time." };
  if (at <= nowMs) return { ok: false, error: "The end time must be in the future." };
  if (at - nowMs > MAX_SNOOZE_DAYS * DAY_MS) {
    return { ok: false, error: `A snooze can last at most ${MAX_SNOOZE_DAYS} days.` };
  }
  return { ok: true, value: new Date(at).toISOString() };
}

/** "2 snoozed · 1 dismissed this week" for the foot line; null when nothing is hidden. */
export function footText(hidden: {
  snoozed: readonly unknown[];
  dismissed: readonly unknown[];
  dismissedThisWeek: number;
}): string | null {
  const parts: string[] = [];
  if (hidden.snoozed.length > 0) parts.push(`${hidden.snoozed.length} snoozed`);
  if (hidden.dismissedThisWeek > 0) parts.push(`${hidden.dismissedThisWeek} dismissed this week`);
  else if (hidden.dismissed.length > 0) parts.push(`${hidden.dismissed.length} dismissed`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** A filter the assistant put on the list (`ui.filter`): a field the page knows and a value. */
export interface InboxFilter {
  field: string;
  value: string;
}

/** Whether an item passes the filter: group by id or label, kind by prefix, entity by name or id. */
export function matchesInboxFilter(item: InboxItem, f: InboxFilter): boolean {
  const v = f.value.trim().toLowerCase();
  switch (f.field) {
    case "group":
      return item.group.toLowerCase() === v || (GROUP_LABELS[item.group] ?? "").toLowerCase() === v;
    case "kind":
      return (
        item.kind.toLowerCase() === v ||
        item.kind.toLowerCase().startsWith(`${v}.`) ||
        item.kind.toLowerCase().startsWith(`${v}:`)
      );
    case "entity":
      return item.entity.name.toLowerCase() === v || item.entity.id.toLowerCase() === v;
    default:
      return true;
  }
}
