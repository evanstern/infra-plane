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
];

/** Proposed in round 1; round 2 changes five icons (fix 4) and renames Update pinned to held (fix 8). */
export const CHANGED = ["Backup:missing", "Proof age:none", "Drift:unchecked", "Run:submitted", "Update:held", "Coverage:gap"];
export const PROPOSED = [
  e("Backup", "verified", "CircleCheck:filled", "ok", "mid"),
  e("Backup", "running", "HalfCircle", "action", "solid"),
  e("Backup", "failed", "CircleX:filled", "danger", "solid"),
  e("Backup", "missing", "ArchiveX", "action", "solid"),
  e("Backup", "unverified", "CircleHelp", "unknown", "pale", { dashed: true }),

  e("Proof age", "fresh", "ShieldCheck", "ok", "mid"),
  e("Proof age", "due", "Clock", "stale", "pale"),
  e("Proof age", "overdue", "ShieldAlert", "action", "solid"),
  e("Proof age", "none", "ShieldOff", "unknown", "pale", { dashed: true }),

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
  e("Coverage", "gap", "SquareDashed", "action", "solid"),
  e("Coverage", "not-applicable", "CircleMinus", "neutral", "pale", { label: "not applicable" }),
];

const index = new Map(
  [...EXISTING, ...PROPOSED, ...EXTRA].map((s) => [`${s.family}:${s.state}`, s]),
);

export function findState(family, state) {
  const s = index.get(`${family}:${state}`);
  if (!s) throw new Error(`unknown state ${family}:${state}`);
  return s;
}

export const families = (list) => [...new Set(list.map((s) => s.family))];
