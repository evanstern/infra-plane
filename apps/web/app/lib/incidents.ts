// Pure helpers for the incident screens (spec 066): addresses, the Declare form's checks, and the
// postmortem editor's dirty-section bookkeeping. No React and no network here.
import {
  ALERT_SEVERITIES,
  type AlertSeverity,
  INCIDENT_ID_PATTERN,
  INCIDENT_TITLE_MAX,
  type IncidentNoteView,
  type IncidentView,
  type PlanStatus,
  type PostmortemSection,
  type PostmortemSectionId,
  type TimelineEventView,
} from "@infra-plane/contracts";
import { toActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import type { InboxItem } from "~/lib/api";

/** The incident page. There is no list page (D7). */
export const incidentPagePath = (id: string): string => `/incidents/${encodeURIComponent(id)}`;

/** An incident id from a query value, or null when it is not one (the plan page's link back). */
export const incidentIdFromParam = (raw: string | null): string | null =>
  raw !== null && INCIDENT_ID_PATTERN.test(raw) ? raw : null;

export const SEVERITY_OPTIONS: readonly AlertSeverity[] = ALERT_SEVERITIES;

/** Critical when the item cannot wait, warning otherwise; the operator can change it. */
export function defaultSeverity(item: Pick<InboxItem, "group">): AlertSeverity {
  return item.group === "cannot-wait" ? "critical" : "warning";
}

/** Whether the Inbox item's own secondary action is the "Declare incident" suggestion (D3). */
export const isDeclareSuggestion = (secondary: InboxItem["secondary"]): boolean =>
  secondary !== null && secondary.label === "Declare incident";

/** Kinds that must not offer Declare: an incident item is already one. */
export const canDeclareFrom = (kind: string): boolean => kind !== "incident.open";

export type FormCheck<T> = { ok: true; value: T } | { ok: false; error: string };

export function checkTitle(raw: string): FormCheck<string> {
  const title = raw.trim();
  if (title === "") return { ok: false, error: "Give the incident a title." };
  if (title.length > INCIDENT_TITLE_MAX) {
    return { ok: false, error: `Keep the title under ${INCIDENT_TITLE_MAX} characters.` };
  }
  return { ok: true, value: title };
}

/** `vm:101` entity keys that have a VM to plan against: `[101, ...]`. */
export function vmIdsOf(entities: readonly string[]): number[] {
  return entities.flatMap((e) => {
    const m = /^vm:([1-9][0-9]*)$/.exec(e);
    return m?.[1] ? [Number(m[1])] : [];
  });
}

/** The section ids whose text differs from the saved draft. */
export function dirtySections(
  saved: readonly PostmortemSection[],
  edited: Readonly<Record<string, string>>,
): PostmortemSectionId[] {
  return saved
    .filter((s) => edited[s.id] !== undefined && edited[s.id] !== s.body)
    .map((s) => s.id);
}

/** A linked plan as the page has read it: its id and where it stands. */
export interface BriefPlan {
  planId: string;
  status: PlanStatus;
}

/** A plan that still needs the operator: waiting for approval, or approved and not yet run. */
export const planWaits = (status: PlanStatus): boolean =>
  status === "pending" || status === "approved";

/** How many entities the brief names before "and N more". */
export const BRIEF_TOUCHES = 3;

export interface IncidentBrief {
  /** One sentence on where the incident stands. */
  sentence: string;
  /** The first entities it touches, and how many more there are. */
  touches: string[];
  moreTouches: number;
  /** When it was declared: relative and absolute. */
  since: { relative: string; absolute: string };
  /** The newest evidence row, or null when there is none. */
  now: { fact: string; source: string } | null;
}

const actorName = (actor: Parameters<typeof toActorTag>[0]): string =>
  toActorTag(actor).name ?? "someone";

/** The first sentence of a resolution, ended with a full stop. */
function firstSentence(text: string): string {
  const flat = text.trim().replace(/\s+/g, " ");
  const end = /[.!?](\s|$)/.exec(flat);
  const one = end ? flat.slice(0, end.index + 1) : flat;
  return /[.!?]$/.test(one) ? one : `${one}.`;
}

/**
 * The brief at the top of the incident page, built from the view's data and the linked plans'
 * states; no model writes it. `nowMs` is the page's clock, so the words are testable.
 */
export function incidentBrief(
  view: IncidentView,
  plans: readonly BriefPlan[],
  nowMs: number,
): IncidentBrief {
  let sentence: string;
  if (view.status === "resolved") {
    const at = view.resolvedAt ?? view.resolution?.at ?? view.declaredAt;
    const rel = formatAgo(at, nowMs);
    if (view.postmortem) {
      sentence = `Resolved ${rel}. The postmortem is filed.`;
    } else if (view.resolution) {
      sentence = `Resolved ${rel} by ${actorName(view.resolution.by)}: ${firstSentence(view.resolution.text)}`;
    } else {
      sentence = `Resolved ${rel}.`;
    }
  } else if (view.status === "acknowledged") {
    const who = view.acknowledgedBy ? actorName(view.acknowledgedBy) : "Someone";
    const rel = formatAgo(view.acknowledgedAt ?? view.declaredAt, nowMs);
    sentence = `${who} is on it since ${rel}.`;
    if (plans.some((p) => p.status === "pending")) sentence += " A plan to fix it waits for you.";
  } else {
    sentence = `Declared ${formatAgo(view.declaredAt, nowMs)} by ${actorName(view.declaredBy)}; nobody has picked it up.`;
  }
  const newest = [...view.evidence].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))[0];
  return {
    sentence,
    touches: view.entities.slice(0, BRIEF_TOUCHES),
    moreTouches: Math.max(0, view.entities.length - BRIEF_TOUCHES),
    since: { relative: formatAgo(view.declaredAt, nowMs), absolute: formatTime(view.declaredAt) },
    now: newest ? { fact: newest.fact, source: newest.source } : null,
  };
}

const sameActor = (a: IncidentNoteView["by"], b: IncidentNoteView["by"]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** Whether `event` is the timeline's own line for `note` (same time, same actor, same text). */
function isNoteEvent(event: TimelineEventView, note: IncidentNoteView): boolean {
  if (event.at !== note.at || !sameActor(event.actor, note.by)) return false;
  // The event's summary is "Incident <title>: <text>", clipped; compare the start of the text.
  return event.summary.includes(`: ${note.text.slice(0, 40)}`);
}

/**
 * What happened, oldest first: the incident's events and its members' events with the notes as
 * entries (the view's events come newest first). The view's `events` already carry a line for each note; that line is dropped for the
 * note's own entry, which holds the text in full. A note and an event at the same time keep the
 * note after the event.
 */
export function whatHappened(
  events: readonly TimelineEventView[],
  notes: readonly IncidentNoteView[],
): TimelineEventView[] {
  const taken = new Set<string>();
  const entries = notes.map((note) => {
    const twin = events.find((e) => !taken.has(e.id) && isNoteEvent(e, note));
    if (twin) taken.add(twin.id);
    const entry: TimelineEventView = {
      id: `note:${note.id}`,
      at: note.at,
      kind: "incident",
      actor: note.by,
      via: null,
      summary: `Note: ${note.text}`,
      entity: null,
      outcome: null,
      link: null,
      source: "incidents",
    };
    return { entry, note: true };
  });
  const all = [
    ...[...events]
      .reverse()
      .filter((e) => !taken.has(e.id))
      .map((entry) => ({ entry, note: false })),
    ...entries,
  ];
  return all
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) =>
      a.entry.at < b.entry.at
        ? -1
        : a.entry.at > b.entry.at
          ? 1
          : a.note !== b.note
            ? a.note
              ? 1
              : -1
            : a.i - b.i,
    )
    .map((x) => x.entry);
}
