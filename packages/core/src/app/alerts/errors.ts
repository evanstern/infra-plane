// Refusals of the alert surfaces (spec 059). `code` is a registry code the API maps to its status.
import type { ErrorCode } from "@infra-plane/contracts";

export type AlertsErrorCode = Extract<
  ErrorCode,
  | "alerts.bad_token"
  | "alerts.bad_payload"
  | "alerts.unknown_sender"
  | "alerts.unknown_group"
  | "alerts.unknown_notifier"
  | "alerts.unknown_detector"
>;

export class AlertsError extends Error {
  readonly code: AlertsErrorCode;
  constructor(code: AlertsErrorCode, message: string) {
    super(message);
    this.name = "AlertsError";
    this.code = code;
  }
}

export const isAlertsError = (e: unknown): e is AlertsError => e instanceof AlertsError;
