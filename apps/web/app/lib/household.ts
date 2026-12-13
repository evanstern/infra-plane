// The household status page as the web shows it (spec 133, ADR-0126). Pure helpers and the one
// hook that sends a household-only person to /status.
import {
  HOUSEHOLD_STATE_LABELS,
  type HouseholdState,
  type StatusNoteView,
} from "@infra-plane/contracts";
import type { IconKey } from "@infra-plane/ui/lib/states";
import { findState } from "@infra-plane/ui/lib/states";

export const STATUS_ADDRESS = "/status";

/** The status page is auto-refreshed this often; a person can leave it open on a wall tablet. */
export const STATUS_REFRESH_MS = 60_000;

/**
 * Each household word borrows the look of one Check state, so colour, icon and word always travel
 * together and the page matches the rest of the app: Working is `up`, Slow is `flapping`, Not
 * working is `down`, Unknown is `silent`.
 */
const CHECK_STATE: Readonly<Record<HouseholdState, string>> = {
  working: "up",
  slow: "flapping",
  "not-working": "down",
  unknown: "silent",
};

export interface HouseholdBadgeSpec {
  /** The word shown: Working, Slow, Not working or Unknown. */
  label: string;
  icon: IconKey;
  /** The pill token pair, `--<token>-bg` and `--<token>-fg`. */
  token: string;
}

export const householdBadge = (state: HouseholdState): HouseholdBadgeSpec => {
  const entry = findState("Check", CHECK_STATE[state]);
  const hue = entry?.hue === "unknown" ? "neutral" : (entry?.hue ?? "neutral");
  const rung = entry?.rung ?? "pale";
  const token =
    rung === "mid"
      ? `pill-${hue}-mid`
      : rung === "pale" && hue === "danger"
        ? "pill-dangerpale"
        : `pill-${hue}`;
  return { label: HOUSEHOLD_STATE_LABELS[state], icon: entry?.icon ?? "CircleHelp", token };
};

/** One line describing how long the page has said so, or null when there is nothing to say. */
export const sinceText = (
  state: HouseholdState,
  since: string | null,
  format: (iso: string) => string,
): string | null => {
  if (since === null) return null;
  if (state === "working") return null;
  return `since ${format(since)}`;
};

/** The note's expiry as the editor shows it: a local date and time for a datetime-local input. */
export const localInputValue = (iso: string | null): string => {
  if (iso === null) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** A datetime-local value as an ISO time with offset; null when empty or not a time. */
export const isoFromLocalInput = (value: string): string | null => {
  if (value.trim() === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** What the service page says about the note a person is looking at. */
export const noteSummary = (note: StatusNoteView | null): string =>
  note === null
    ? "No note. The household page shows no reason for this service."
    : note.expired
      ? "This note has expired and is no longer shown to the household."
      : note.expiresAt === null
        ? "Shown to the household until you clear it."
        : "Shown to the household until it expires.";

/** Addresses a household-only person may request: the status page and the auth endpoints. */
export const isHouseholdAddress = (pathname: string): boolean =>
  pathname === STATUS_ADDRESS || pathname === "/auth" || pathname.startsWith("/auth/");
