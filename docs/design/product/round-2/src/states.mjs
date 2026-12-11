// The state table for the mock-ups: the entries of packages/ui/src/lib/states.ts that the pages
// use, plus the families this round proposes. Shape matches StateEntry: icon, hue, rung, dashed.
const e = (family, state, icon, hue, rung, extra = {}) => ({
  family,
  state,
  label: extra.label ?? state,
  icon,
  hue,
  rung,
  dashed: extra.dashed === true,
});

/** Existing entries, unchanged. */
export const EXISTING = [
  e("VM", "running", "Circle:filled", "ok", "mid"),
  e("VM", "stopped", "Circle:ring", "neutral", "pale"),
  e("Node", "online", "Circle:filled", "ok", "mid"),
  e("Plan", "pending", "CircleDashed", "action", "solid"),
  e("Plan", "applied", "CircleCheck:filled", "ok", "mid"),
  e("Step", "pending", "CircleDashed", "neutral", "pale"),
  e("Outcome", "succeeded", "CircleCheck:filled", "ok", "mid"),
  e("Outcome", "failed", "CircleX:filled", "danger", "solid"),
  e("Citation", "supported", "CircleCheck:ring", "ok", "mid"),
  e("Citation", "stale", "Clock", "stale", "pale"),
  e("Audit outcome", "refused", "Ban", "danger", "solid"),
  e("Marker", "stale-data", "History", "stale", "pale", { label: "stale data" }),
  e("Node", "offline", "CircleX:ring", "danger", "pale"),
];

/**
 * Built by backup proof (TASK-39, spec 030), copied from packages/ui/src/lib/states.ts with their
 * icons and rungs. Round 2 first proposed a Backup and a Proof age family; these replace them.
 */
export const BACKUP_BUILT = [
  e("Verification", "verified", "CircleCheck:ring", "ok", "mid"),
  e("Verification", "failed", "CircleX:filled", "danger", "solid"),
  e("Verification", "unverified", "CircleHelp", "unknown", "pale", { dashed: true }),
  e("Verification", "pending", "CircleDashed", "neutral", "pale"),
  e("Restore proof", "passed", "CircleCheck:filled", "ok", "mid"),
  e("Restore proof", "failed", "CircleX:filled", "danger", "solid"),
  e("Backup flag", "no-backup", "CircleAlert", "action", "solid", { label: "no backup" }),
  e("Backup flag", "restore-failed", "Ban", "action", "solid", { label: "restore failed" }),
  e("Backup flag", "verification-failed", "CircleX:filled", "action", "solid", {
    label: "verification failed",
  }),
  e("Backup flag", "overdue", "Clock", "info", "mid"),
  e("Backup flag", "size-drop", "HalfCircle", "info", "mid", { label: "size drop" }),
  e("Backup flag", "unproven", "CircleHelp", "violet", "pale"),
  e("Backup flag", "proof-stale", "History", "stale", "pale", { label: "proof stale" }),
];

/**
 * Proposed in round 1; round 2 changes icons (fix 4) and renames Update pinned to held (fix 8).
 * Backup missing and Proof none are gone: the built Backup flag family covers them.
 */
export const CHANGED = ["Coverage:gap", "Drift:unchecked", "Run:submitted", "Update:held"];
export const PROPOSED = [
  e("Expiry", "valid", "Circle:filled", "ok", "mid"),
  e("Expiry", "expiring", "Hourglass", "action", "solid"),
  e("Expiry", "expired", "CircleX:filled", "danger", "solid"),

  e("Drift", "in-sync", "Equal", "ok", "mid", { label: "in sync" }),
  e("Drift", "drifted", "GitCompare", "action", "solid"),
  e("Drift", "unchecked", "EyeOff", "neutral", "pale"),

  e("Check", "up", "Circle:filled", "ok", "mid"),
  e("Check", "down", "CircleX:filled", "danger", "solid"),
  e("Check", "flapping", "Activity", "action", "solid"),
  e("Check", "silent", "BellOff", "stale", "pale"),

  e("Incident", "open", "Siren", "action", "solid"),
  e("Incident", "acknowledged", "HalfCircle", "info", "mid"),
  e("Incident", "resolved", "CircleCheck:ring", "neutral", "pale"),

  e("Run", "submitted", "Send", "neutral", "pale"),
  e("Run", "working", "HalfCircle", "action", "solid"),
  e("Run", "input-required", "Hand", "action", "solid", { label: "input required" }),
  e("Run", "completed", "CircleCheck:filled", "ok", "mid"),
  e("Run", "failed", "CircleX:filled", "danger", "solid"),
  e("Run", "canceled", "Ban", "neutral", "pale"),

  e("Update", "available", "ArrowUpCircle", "info", "mid"),
  e("Update", "held", "Pin", "neutral", "pale"),
  e("Update", "current", "CircleCheck:ring", "ok", "mid"),
];

/**
 * Not in the brief. The coverage matrix has columns with no family of their own (documented,
 * image-pinned, log-capped), so the mock-ups need a yes, no and not-applicable state for them.
 */
export const EXTRA = [
  e("Coverage", "covered", "CircleCheck:ring", "ok", "mid"),
  e("Coverage", "gap", "SquareX", "action", "solid"),
  e("Coverage", "not-applicable", "CircleMinus", "neutral", "pale", { label: "not applicable" }),
];

const index = new Map(
  [...EXISTING, ...BACKUP_BUILT, ...PROPOSED, ...EXTRA].map((s) => [`${s.family}:${s.state}`, s]),
);

export function findState(family, state) {
  const s = index.get(`${family}:${state}`);
  if (!s) throw new Error(`unknown state ${family}:${state}`);
  return s;
}

export const families = (list) => [...new Set(list.map((s) => s.family))];
