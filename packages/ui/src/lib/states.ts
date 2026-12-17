// The state table: the single source of truth for every status the UI shows (spec 002, FR-011).
// Each entry pairs a family and a state with an icon, a label, a hue and a rung.
// scripts/check-tokens.mjs reads this file and enforces the rules written in plan.md.
// Keep this file free of runtime imports: the check script loads it directly under Node.

export type Family =
  | "VM"
  | "Plan"
  | "Outcome"
  | "Audit outcome"
  | "Step"
  | "Citation"
  | "Marker"
  | "Node"
  | "VM lock"
  | "Agent key"
  | "Verification"
  | "Source check"
  | "Backup flag"
  | "Restore proof"
  | "Check"
  | "Coverage"
  | "Drift"
  | "Expiry"
  | "Hygiene"
  | "Run"
  | "Capacity"
  | "Hypothesis"
  | "Provenance"
  | "Secret"
  | "Network"
  | "Engine"
  | "Capability"
  | "Incident"
  | "Device"
  | "Memory";

export type Hue =
  | "ok"
  | "neutral"
  | "violet"
  | "unknown"
  | "action"
  | "info"
  | "danger"
  | "stale"
  | "warn";

/** Pale marks a passive state, mid a settled one, solid a state that needs action or is in flight. */
export type Rung = "pale" | "mid" | "solid";

/**
 * A Lucide icon name, or a custom icon from components/ds/icons.tsx. The suffix after the colon
 * picks a drawing of the same icon: filled or ring. Two states of one family never share a key.
 */
export type IconKey =
  | "Circle:filled"
  | "Circle:ring"
  | "CirclePause"
  | "CircleHelp"
  | "CircleDashed"
  | "CircleX:filled"
  | "CircleX:ring"
  | "CircleX"
  | "CircleAlert"
  | "CircleCheck:filled"
  | "CircleCheck:ring"
  | "Hourglass"
  | "Ban"
  | "SkipForward"
  | "LoaderCircle"
  | "Clock"
  | "History"
  | "TriangleAlert"
  | "HalfCircle"
  | "ThreeQuarterCircle"
  | "Lock"
  | "LockOpen"
  | "FileX"
  | "ShieldX"
  | "ShieldQuestion"
  | "TrendingDown"
  | "CalendarX"
  | "Activity"
  | "BellOff"
  | "SquareX"
  | "CircleMinus"
  | "ArrowUpCircle"
  | "ShieldAlert"
  | "RotateCcw"
  | "Send"
  | "Hand"
  | "TrendingUp"
  | "HardDrive"
  | "FileText"
  | "Lightbulb"
  | "GitCompareArrows"
  | "Siren"
  | "UserCheck";

export interface StateEntry {
  readonly family: Family;
  readonly state: string;
  readonly label: string;
  readonly icon: IconKey;
  readonly hue: Hue;
  readonly rung: Rung;
  /** Draw the pill with a dashed outline: the value is unknown. */
  readonly dashed?: true;
}

const entry = (
  family: Family,
  state: string,
  icon: IconKey,
  hue: Hue,
  rung: Rung,
  extra: { label?: string; dashed?: true } = {},
): StateEntry => ({
  family,
  state,
  label: extra.label ?? state,
  icon,
  hue,
  rung,
  ...(extra.dashed ? { dashed: true as const } : {}),
});

export const STATES: readonly StateEntry[] = [
  entry("VM", "running", "Circle:filled", "ok", "mid"),
  entry("VM", "stopped", "Circle:ring", "neutral", "pale"),
  entry("VM", "paused", "CirclePause", "violet", "mid"),
  entry("VM", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  entry("Plan", "pending", "CircleDashed", "action", "solid"),
  entry("Plan", "approved", "HalfCircle", "info", "mid"),
  entry("Plan", "rejected", "CircleX", "neutral", "pale"),
  entry("Plan", "expired", "Hourglass", "neutral", "pale"),
  entry("Plan", "invalid", "CircleAlert", "danger", "pale"),
  entry("Plan", "applying", "ThreeQuarterCircle", "action", "solid"),
  entry("Plan", "applied", "CircleCheck:filled", "ok", "mid"),

  entry("Outcome", "succeeded", "CircleCheck:filled", "ok", "mid"),
  entry("Outcome", "failed", "CircleX:filled", "danger", "solid"),
  entry("Outcome", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  entry("Audit outcome", "allowed", "CircleCheck:ring", "ok", "mid"),
  entry("Audit outcome", "refused", "Ban", "danger", "solid"),
  entry("Audit outcome", "input_required", "CircleDashed", "action", "pale"),

  entry("Step", "pending", "CircleDashed", "neutral", "pale"),
  entry("Step", "running", "HalfCircle", "action", "solid"),
  entry("Step", "succeeded", "CircleCheck:filled", "ok", "mid"),
  entry("Step", "failed", "CircleX:filled", "danger", "solid"),
  entry("Step", "skipped", "SkipForward", "neutral", "pale"),
  entry("Step", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  entry("Citation", "supported", "CircleCheck:ring", "ok", "mid"),
  entry("Citation", "unsupported", "CircleX:ring", "danger", "solid"),
  entry("Citation", "checking", "LoaderCircle", "violet", "pale"),
  entry("Citation", "stale", "Clock", "stale", "pale"),
  entry("Citation", "not-verified", "CircleHelp", "unknown", "pale", {
    label: "not verified",
    dashed: true,
  }),

  entry("Marker", "stale-data", "History", "stale", "pale", { label: "stale data" }),
  entry("Marker", "destructive", "TriangleAlert", "warn", "solid"),
  entry("Marker", "uncited", "CircleDashed", "unknown", "mid", { dashed: true }),
  // Spec 069: a sentence whose two cited sources disagree. Action solid, not warn: warn is reserved
  // for destructive state (ADR-0050, Marks).
  entry("Marker", "sources-disagree", "GitCompareArrows", "action", "solid", {
    label: "sources disagree",
  }),

  entry("Node", "online", "Circle:filled", "ok", "mid"),
  entry("Node", "offline", "CircleX:ring", "danger", "pale"),
  entry("Node", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  entry("VM lock", "locked", "Lock", "violet", "mid"),
  entry("VM lock", "unlocked", "LockOpen", "neutral", "pale"),

  entry("Agent key", "active", "CircleCheck:ring", "ok", "mid"),
  entry("Agent key", "revoked", "Ban", "neutral", "pale"),

  // Backup verification (spec 030): "unverified" is a state of its own, not a flag.
  entry("Verification", "verified", "CircleCheck:ring", "ok", "mid"),
  entry("Verification", "failed", "CircleX:filled", "danger", "solid"),
  entry("Verification", "unverified", "CircleHelp", "unknown", "pale", { dashed: true }),
  entry("Verification", "pending", "CircleDashed", "neutral", "pale"),

  // The backup source's own integrity check (spec 102), named so it is not read as the restore
  // result. "not checked" is muted, never warning: a source that never checks is not a fault.
  entry("Source check", "verified", "CircleCheck:ring", "ok", "mid", { label: "checked" }),
  entry("Source check", "failed", "CircleX:filled", "danger", "solid", { label: "check failed" }),
  entry("Source check", "unverified", "CircleHelp", "neutral", "pale", { label: "not checked" }),
  entry("Source check", "pending", "CircleDashed", "neutral", "pale", { label: "checking" }),

  // A restore proof's outcome reads "passed" or "failed", as the proof form and schema do.
  entry("Restore proof", "passed", "CircleCheck:filled", "ok", "mid"),
  entry("Restore proof", "failed", "CircleX:filled", "danger", "solid"),

  // Backup flags, in the order of severity the server sorts by.
  entry("Backup flag", "no-backup", "CircleAlert", "action", "solid", { label: "no backup" }),
  entry("Backup flag", "restore-failed", "ShieldX", "action", "solid", { label: "restore failed" }),
  entry("Backup flag", "verification-failed", "FileX", "action", "solid", {
    label: "verification failed",
  }),
  entry("Backup flag", "overdue", "Clock", "info", "mid"),
  entry("Backup flag", "unscheduled", "CalendarX", "info", "mid", { label: "Not scheduled" }),
  entry("Backup flag", "size-drop", "TrendingDown", "info", "mid", { label: "size drop" }),
  entry("Backup flag", "unproven", "ShieldQuestion", "violet", "pale"),
  entry("Backup flag", "proof-stale", "History", "stale", "pale", { label: "proof stale" }),

  // Check (additions-proposal §1.2, spec 034 D8): the Inbox's sources-reporting list is its first user.
  entry("Check", "up", "Circle:filled", "ok", "mid"),
  entry("Check", "down", "CircleX:filled", "danger", "solid"),
  entry("Check", "flapping", "Activity", "action", "solid"),
  entry("Check", "silent", "BellOff", "stale", "pale"),

  // Coverage (additions-proposal §1.2, spec 046): the matrix's columns with no family of their own.
  entry("Coverage", "covered", "CircleCheck:ring", "ok", "mid"),
  entry("Coverage", "gap", "SquareX", "action", "solid"),
  entry("Coverage", "not-applicable", "CircleMinus", "neutral", "pale", {
    label: "not applicable",
  }),

  // Drift (additions-proposal §1.2, spec 056): a stack's declared, on-host and running columns.
  entry("Drift", "in-sync", "CircleCheck:ring", "ok", "mid", { label: "in sync" }),
  entry("Drift", "drifted", "CircleAlert", "action", "solid"),
  entry("Drift", "missing", "CircleDashed", "action", "solid"),
  entry("Drift", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  // Expiry (additions-proposal §1.2, spec 065): a certificate, domain or VPN key against its notice
  // window. `expired` takes the danger hue (§1.6); `expiring` is action solid, no amber.
  // Device (spec 129): a discovered device the estate has not accounted for, one it adopted, one it ignores.
  entry("Device", "unknown", "CircleHelp", "action", "solid", { label: "unadopted" }),
  entry("Device", "adopted", "Circle:filled", "ok", "mid"),
  entry("Device", "ignored", "CircleDashed", "neutral", "pale"),

  // Memory (spec 179): a note waits for an operator, needs its full text read first, was held back
  // by the guard, is kept, or has passed its expiry.
  entry("Memory", "proposed", "CircleDashed", "action", "solid"),
  entry("Memory", "needs-review", "CircleAlert", "action", "solid"),
  entry("Memory", "blocked", "Ban", "neutral", "mid"),
  entry("Memory", "accepted", "CircleCheck:filled", "ok", "mid"),
  entry("Memory", "expiring", "Clock", "stale", "pale"),
  entry("Memory", "expired", "Hourglass", "neutral", "pale"),
  entry("Expiry", "valid", "Circle:filled", "ok", "mid"),
  entry("Expiry", "expiring", "Hourglass", "action", "solid"),
  entry("Expiry", "expired", "CircleX:filled", "danger", "solid"),

  // Hygiene (additions-proposal §5, spec 048 D5): a host's worst state; no danger hue.
  entry("Hygiene", "current", "CircleCheck:ring", "ok", "mid", { label: "up to date" }),
  entry("Hygiene", "updates", "ArrowUpCircle", "info", "mid", { label: "updates pending" }),
  entry("Hygiene", "security", "ShieldAlert", "action", "solid", { label: "security updates" }),
  entry("Hygiene", "reboot", "RotateCcw", "action", "solid", { label: "reboot required" }),
  entry("Hygiene", "unknown", "CircleHelp", "unknown", "pale", {
    label: "not collected",
    dashed: true,
  }),

  // Run (additions-proposal §1.2, spec 052): the A2A task states of ADR-0008.
  entry("Run", "submitted", "Send", "neutral", "pale"),
  entry("Run", "working", "HalfCircle", "action", "solid"),
  entry("Run", "input-required", "Hand", "action", "solid", { label: "input required" }),
  entry("Run", "completed", "CircleCheck:filled", "ok", "mid"),
  entry("Run", "failed", "CircleX:filled", "danger", "solid"),
  entry("Run", "canceled", "Ban", "neutral", "pale"),

  // Capacity (spec 060): "will storage fill". `full` is warn, not danger: danger is reserved for
  // failure and refusal, and a full disk is a state to act on before it fails.
  entry("Capacity", "ok", "Circle:filled", "ok", "mid"),
  entry("Capacity", "filling", "TrendingUp", "info", "mid"),
  entry("Capacity", "full", "HardDrive", "warn", "solid"),
  entry("Capacity", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),
  // Hypothesis (spec 053 D4): what an investigator believes about its subject, newest state wins.
  entry("Hypothesis", "open", "CircleHelp", "action", "solid"),
  entry("Hypothesis", "supported", "CircleCheck:ring", "ok", "mid"),
  entry("Hypothesis", "ruled-out", "CircleMinus", "neutral", "pale", { label: "ruled out" }),

  // Provenance (spec 069, ADR-0050): where an answer sentence comes from. No danger or warn hue:
  // none of these is a fault.
  entry("Provenance", "documented", "FileText", "info", "pale"),
  entry("Provenance", "observed", "Activity", "ok", "mid"),
  entry("Provenance", "inferred", "Lightbulb", "violet", "pale", { dashed: true }),

  // Secret (additions-proposal §1.2, spec 057): a secret's rotation state, worst first. Names only.
  entry("Secret", "overdue", "Clock", "action", "solid"),
  entry("Secret", "due", "Hourglass", "info", "mid"),
  entry("Secret", "unmanaged", "ShieldAlert", "action", "solid"),
  entry("Secret", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),
  entry("Secret", "no-rule", "CircleMinus", "neutral", "pale", { label: "no rule" }),
  entry("Secret", "fresh", "CircleCheck:ring", "ok", "mid"),

  // Network (spec 074): a proxy route or DNS record against the repository's declarations.
  entry("Network", "in-sync", "CircleCheck:ring", "ok", "mid", { label: "in sync" }),
  entry("Network", "changed", "CircleAlert", "action", "solid"),
  entry("Network", "missing", "CircleDashed", "action", "solid"),
  entry("Network", "extra", "CircleMinus", "info", "mid"),
  entry("Network", "unresolved", "TriangleAlert", "neutral", "mid"),
  entry("Network", "conflict", "CircleX", "action", "solid"),
  entry("Network", "unmanaged", "Lock", "neutral", "pale"),
  entry("Network", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  // Engine (spec 082, additions-proposal 5a.1): a context engine's state from infra-plane's own
  // search calls. `slow` and `unreachable` are the flags; no amber, no red.
  entry("Engine", "reachable", "Circle:filled", "ok", "mid"),
  entry("Engine", "slow", "Hourglass", "info", "mid"),
  entry("Engine", "unreachable", "CircleAlert", "action", "solid"),
  entry("Engine", "not-searched", "CircleDashed", "neutral", "pale", { label: "not searched yet" }),

  // Capability (spec 082, additions-proposal 5a.2): what an adapter reports through capabilities().
  entry("Capability", "reported", "CircleCheck:ring", "ok", "mid"),
  entry("Capability", "in-part", "CircleMinus", "info", "mid", { label: "in part" }),
  entry("Capability", "not-reported", "CircleDashed", "neutral", "pale", { label: "not reported" }),
  entry("Capability", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),

  // Incident (additions-proposal §1.2, spec 066): an open incident needs action; an acknowledged
  // one is being worked; a resolved one is settled.
  entry("Incident", "open", "Siren", "action", "solid"),
  entry("Incident", "acknowledged", "UserCheck", "info", "mid"),
  entry("Incident", "resolved", "CircleCheck:ring", "neutral", "pale"),
];

/**
 * The pill colour tokens for a hue on a rung, without the `--` prefix and without the `-bg` or
 * `-fg` suffix. `unknown` borrows the neutral colours and differs by its dashed outline and icon.
 */
export function pillToken(hue: Hue, rung: Rung): string {
  const h = hue === "unknown" ? "neutral" : hue;
  if (rung === "mid") return `pill-${h}-mid`;
  if (rung === "pale" && h === "danger") return "pill-dangerpale";
  return `pill-${h}`;
}

const index = new Map(STATES.map((s) => [`${s.family}:${s.state}`, s]));

export function findState(family: string, state: string): StateEntry | undefined {
  return index.get(`${family}:${state}`);
}
