// Stored records and runtime configuration of the alert service (spec 059, data-model.md). Times
// other than `createdAt` are ISO strings, because stores revive only `createdAt` as a Date.
import type {
  AlertResolution,
  AlertSeverity,
  AlertStatus,
  GroupState,
  NotificationOutcome,
  NotificationReason,
  RouteMatch,
} from "@infra-plane/contracts";
import type { AlertIntakeFormat } from "../../ports/alert-intake.js";
import type { NotifierPort } from "../../ports/notifier.js";
import type { StoredRecord } from "../../ports/record-store.js";

export interface AlertRecord extends StoredRecord {
  /** `<sender>:<sender fingerprint>:<n>` (n counts reopenings). */
  readonly id: string;
  /** `<sender>:<sender fingerprint>`. */
  readonly fingerprint: string;
  readonly sender: string;
  readonly name: string;
  readonly status: AlertStatus;
  readonly resolution: AlertResolution | null;
  readonly severity: AlertSeverity;
  readonly summary: string | null;
  readonly labels: Readonly<Record<string, string>>;
  readonly entity: string | null;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly resolvedAt: string | null;
  readonly count: number;
  readonly senderStartedAt: string | null;
  readonly groupId: string;
}

export interface AlertGroupRecord extends StoredRecord {
  readonly id: string;
  readonly key: string;
  readonly entity: string | null;
  readonly state: GroupState;
  readonly severity: AlertSeverity;
  readonly memberAlerts: readonly string[];
  readonly memberChecks: readonly string[];
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly lastNotifiedAt: string | null;
  readonly notifiedSeverity: AlertSeverity | null;
  /** Added by this card (deviations D7): "detector" when a detector check opened the group. */
  readonly source?: "detector";
  /** Added by this card (deviations D7): when the resolved push was queued; null until then. */
  readonly resolvedNotifiedAt?: string | null;
}

export interface HeartbeatRecord extends StoredRecord {
  /** The detector name. */
  readonly id: string;
  readonly lastPingAt: string;
  readonly pings: number;
}

export interface NotificationRecord extends StoredRecord {
  readonly id: string;
  readonly groupId: string;
  readonly notifier: string;
  readonly route: string;
  readonly attempt: number;
  readonly reason: NotificationReason;
  readonly outcome: NotificationOutcome;
  /** The port error code of a failed attempt, or null. */
  readonly error: string | null;
  readonly at: string;
}

/** A sender as the service runs it: the format adapter and the token's value. */
export interface SenderRuntime {
  readonly name: string;
  readonly format: AlertIntakeFormat;
  /** The bearer token's value, read from the environment by the composition root. */
  readonly token: string;
  /** Null: the service default. */
  readonly staleAfterMs: number | null;
}

export interface NotifierRuntime {
  readonly port: NotifierPort;
  /** Public origin of infra-plane for the push's links; null: links are paths. */
  readonly linkBase: string | null;
}

export interface RouteRuntime {
  readonly name: string;
  readonly match: RouteMatch;
  readonly notifiers: readonly string[];
  readonly sendResolved: boolean;
  /** Null: the service default. */
  readonly repeatAfterMs: number | null;
}

export interface AlertDefaultsRuntime {
  readonly groupWindowMs: number;
  readonly staleAfterMs: number;
  readonly repeatAfterMs: number;
  readonly evaluateEveryMs: number;
}

export const DEFAULT_ALERT_DEFAULTS: AlertDefaultsRuntime = {
  groupWindowMs: 5 * 60_000,
  staleAfterMs: 2 * 3_600_000,
  repeatAfterMs: 4 * 3_600_000,
  evaluateEveryMs: 60_000,
};

export const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = {
  info: 0,
  warning: 1,
  critical: 2,
};

/** The Inbox item id of a group (kind `alert.group`, spec 034 D3 `<kind>:<subject>`). */
export const alertGroupItemId = (groupId: string): string => `alert.group:${groupId}`;
