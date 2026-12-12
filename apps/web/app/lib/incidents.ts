// Pure helpers for the incident screens (spec 066): addresses, the Declare form's checks, and the
// postmortem editor's dirty-section bookkeeping. No React and no network here.
import {
  ALERT_SEVERITIES,
  type AlertSeverity,
  INCIDENT_ID_PATTERN,
  INCIDENT_TITLE_MAX,
  type PostmortemSection,
  type PostmortemSectionId,
} from "@infra-plane/contracts";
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
