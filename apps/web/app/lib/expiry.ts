// The Expiry report, the Health tab section and Settings → Expiry windows (spec 065): words and
// small pure helpers. No React, no fetching.
import {
  EXPIRY_KINDS,
  type ExpiryErrorWord,
  type ExpiryItemView,
  type ExpiryKind,
  type ExpiryReportView,
  type ExpiryTunnelView,
  type ExpiryWindowsPatch,
  type ExpiryWindowsView,
} from "@infra-plane/contracts";

export const EXPIRY_REPORT_ADDRESS = "/estate/reports/expiry";

export const KIND_LABEL: Readonly<Record<ExpiryKind, string>> = {
  certificate: "Certificate",
  domain: "Domain",
  "vpn-key": "VPN key",
};

export const ERROR_TEXT: Readonly<Record<ExpiryErrorWord, string>> = {
  unreachable: "could not be reached",
  timeout: "timed out",
  forbidden: "refused access",
  "not-found": "was not found",
  invalid: "gave an answer that could not be read",
  unsupported: "does not support this",
};

const days = (n: number): string => `${n} day${n === 1 ? "" : "s"}`;

/** "5 days", "less than a day", "expired today", "expired 2 days ago". */
export function daysLeftText(item: Pick<ExpiryItemView, "state" | "daysLeft">): string {
  if (item.state === "expired") {
    return item.daysLeft >= 0 ? "expired today" : `expired ${days(-item.daysLeft)} ago`;
  }
  return item.daysLeft < 1 ? "less than a day" : days(item.daysLeft);
}

/** Items first (soonest first, as the server sends them), then tunnels by name. */
export function itemsFor(report: ExpiryReportView, entity: string): ExpiryItemView[] {
  return report.items.filter((i) => i.entity === entity);
}

export function tunnelsFor(report: ExpiryReportView, entity: string): ExpiryTunnelView[] {
  return report.tunnels.filter((t) => t.entity === entity);
}

/** The sources whose newest read failed, with the word the server gave. */
export function failingSources(report: ExpiryReportView) {
  return report.sources.filter((s) => !s.ok);
}

// --- Windows -----------------------------------------------------------------------------------

export type WindowField = "noticeDays" | "soonDays";

/** One text input per kind and field; empty means "no override: use the file value". */
export type WindowsForm = Record<ExpiryKind, Record<WindowField, string>>;

export function formFromWindows(view: ExpiryWindowsView): WindowsForm {
  const form = {} as WindowsForm;
  for (const k of EXPIRY_KINDS) {
    form[k] = {
      noticeDays: String(view.overrides[k]?.noticeDays ?? ""),
      soonDays: String(view.overrides[k]?.soonDays ?? ""),
    };
  }
  return form;
}

export type WindowsParse =
  | { ok: true; windows: ExpiryWindowsPatch }
  | { ok: false; problems: string[] };

/**
 * The form as the PUT body. A blank field is no override; a value that equals the file's is still
 * an override (the operator typed it). Checks what the server checks, so the common mistakes are
 * said before the round trip: a whole number of days, 1 to 3650, and soon not above notice.
 */
export function windowsFromForm(form: WindowsForm, view: ExpiryWindowsView): WindowsParse {
  const problems: string[] = [];
  const windows: Record<string, Record<string, number>> = {};
  for (const k of EXPIRY_KINDS) {
    const patch: Record<string, number> = {};
    for (const f of ["noticeDays", "soonDays"] as const) {
      const raw = form[k][f].trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 3650) {
        problems.push(
          `${KIND_LABEL[k]} ${FIELD_LABEL[f].toLowerCase()}: a whole number of days, 1 to 3650`,
        );
        continue;
      }
      patch[f] = n;
    }
    if (Object.keys(patch).length > 0) windows[k] = patch;
  }
  if (problems.length === 0) {
    for (const k of EXPIRY_KINDS) {
      const notice = windows[k]?.noticeDays ?? view.baseline[k].noticeDays;
      const soon = windows[k]?.soonDays ?? view.baseline[k].soonDays;
      if (soon > notice)
        problems.push(`${KIND_LABEL[k]}: the soon window cannot be longer than the notice window`);
    }
  }
  return problems.length > 0
    ? { ok: false, problems }
    : { ok: true, windows: windows as ExpiryWindowsPatch };
}

export const FIELD_LABEL: Readonly<Record<WindowField, string>> = {
  noticeDays: "Notice days",
  soonDays: "Soon days",
};
