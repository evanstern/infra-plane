// Stored records of the incident service (spec 066, ADR-0045). Times other than `createdAt` are ISO
// strings, because stores revive only `createdAt` as a Date.
import type {
  ActorView,
  AlertSeverity,
  IncidentEventKind,
  IncidentMemberKind,
  IncidentStatus,
  PostmortemFallback,
  PostmortemOrigin,
  PostmortemSectionId,
  PostmortemSource,
} from "@infra-plane/contracts";
import type { StoredRecord } from "../../ports/record-store.js";

export interface IncidentMemberRecord {
  readonly kind: IncidentMemberKind;
  readonly id: string;
  readonly addedAt: string;
  readonly addedBy: ActorView;
  /** True when an alert group joined by itself (D4). */
  readonly auto: boolean;
}

export interface IncidentNoteRecord {
  readonly id: string;
  readonly at: string;
  readonly by: ActorView;
  readonly text: string;
}

export interface IncidentPlanRecord {
  readonly planId: string;
  readonly linkedAt: string;
  readonly by: ActorView;
}

/** One change of the incident, kept so the Timeline and the draft read it without the audit log. */
export interface IncidentEventRecord {
  /** `<incident id>:e<n>`, stable. */
  readonly id: string;
  readonly at: string;
  readonly kind: IncidentEventKind;
  readonly by: ActorView;
  readonly text: string | null;
  /** Set on the event of a note, which is cited by the note's own id instead. */
  readonly noteId?: string;
}

export interface IncidentFilingRecord {
  readonly urn: string;
  readonly store: string;
  readonly filedAt: string;
  readonly filedBy: ActorView;
}

/** The incident record (D1). Every change is a new version written with compare-and-set. */
export interface IncidentRecord extends StoredRecord {
  readonly id: string;
  readonly title: string;
  readonly severity: AlertSeverity;
  readonly status: IncidentStatus;
  readonly entities: readonly string[];
  readonly members: readonly IncidentMemberRecord[];
  readonly notes: readonly IncidentNoteRecord[];
  readonly plans: readonly IncidentPlanRecord[];
  readonly events: readonly IncidentEventRecord[];
  readonly declaredBy: ActorView;
  readonly declaredAt: string;
  readonly acknowledgedBy?: ActorView;
  readonly acknowledgedAt?: string;
  readonly resolution?: { readonly text: string; readonly by: ActorView; readonly at: string };
  readonly postmortem?: IncidentFilingRecord;
  /** The store has no delete: a deleted incident (D2 inverse) is a tombstone. */
  readonly removed: boolean;
}

export interface PostmortemSectionRecord {
  readonly id: PostmortemSectionId;
  readonly body: string;
}

/** The postmortem draft (D9); one per incident, keyed by the incident id. */
export interface PostmortemDraftRecord extends StoredRecord {
  readonly id: string;
  readonly incidentId: string;
  readonly origin: PostmortemOrigin;
  readonly fallback: PostmortemFallback | null;
  readonly draftedAt: string;
  readonly editedAt: string | null;
  readonly editedBy: ActorView | null;
  readonly sources: readonly PostmortemSource[];
  readonly sections: readonly PostmortemSectionRecord[];
}

/** The Inbox item id of an incident (kind `incident.open`, `<kind>:<subject>`). */
export const incidentItemId = (incidentId: string): string => `incident.open:${incidentId}`;

export const incidentLink = (incidentId: string): string =>
  `/incidents/${encodeURIComponent(incidentId)}`;

export const DEFAULT_INCIDENT_SUGGEST_AFTER_MINUTES = 15;
