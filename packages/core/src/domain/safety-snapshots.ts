// Safety snapshots (spec 050 D3-D5): the snapshot the gate takes before a risky change, how one
// is recognised, which plan took it, and the keep rule that says which are past keeping.
// Pure functions; nothing here reads a hypervisor or a clock.

/** A snapshot whose name starts with this is a safety snapshot (D4). */
export const SAFETY_SNAPSHOT_PREFIX = "ip-safety-";

export const isSafetySnapshotName = (name: string): boolean =>
  name.startsWith(SAFETY_SNAPSHOT_PREFIX);

/** The description of the snapshot taken before a plan; `safetyPlanId` reads the plan id back. */
export const safetySnapshotDescription = (planId: string): string =>
  `infra-plane safety snapshot before plan ${planId}`;

const PLAN_ID = "urn:infra-plane:plan:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CURRENT_DESCRIPTION = new RegExp(`^infra-plane safety snapshot before plan (${PLAN_ID})$`);
/** The rollback's own wording before spec 050: "infra-plane <plan id>: before rollback to <name>". */
const LEGACY_DESCRIPTION = new RegExp(`^infra-plane (${PLAN_ID}): before rollback to `);

/** The plan a safety snapshot's description names; null when it names none. */
export const safetyPlanId = (description: string): string | null =>
  (CURRENT_DESCRIPTION.exec(description) ?? LEGACY_DESCRIPTION.exec(description))?.[1] ?? null;

/** How many safety snapshots of a VM are kept, and how old one may get (spec 050 D5). */
export interface KeepRule {
  readonly keep: number;
  readonly maxAgeDays: number;
}

export const DEFAULT_KEEP_RULE: KeepRule = { keep: 3, maxAgeDays: 30 };

const DAY_MS = 86_400_000;

/**
 * The names of a VM's safety snapshots that are past the keep rule: not among the newest `keep`
 * of them, or older than `maxAgeDays`. The newest is never past the rule, whatever its age. Only
 * safety snapshots count; the rest of the list is ignored. For equal times the later one in the
 * list is the newer, as the hypervisor lists them oldest first.
 */
export const safetyPastKeepRule = (
  snapshots: readonly { readonly name: string; readonly takenAt: Date }[],
  rule: KeepRule,
  now: Date,
): ReadonlySet<string> => {
  const newestFirst = snapshots
    .map((s, at) => ({ ...s, at }))
    .filter((s) => isSafetySnapshotName(s.name))
    .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime() || b.at - a.at);
  const past = new Set<string>();
  newestFirst.forEach((s, rank) => {
    if (rank === 0) return;
    const tooMany = rank >= rule.keep;
    const tooOld = now.getTime() - s.takenAt.getTime() > rule.maxAgeDays * DAY_MS;
    if (tooMany || tooOld) past.add(s.name);
  });
  return past;
};
