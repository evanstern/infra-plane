// Dedupe and grouping rules (spec 059, research R4). Pure: records and checks in, decisions out.
//
// A group's key is its entity key, or `<sender>/<name>` when the alert is unplaced. A new firing
// alert joins the open group with its key (a group stays open until its last member closes, so
// the open group of any age is the one; see deviations D8 on `groupWindow`). Down health checks
// join an open group on their entity; a down `detectors` check opens one.
import type { AlertSeverity } from "@infra-plane/contracts";
import { type AlertGroupRecord, type AlertRecord, SEVERITY_RANK } from "./types.js";

/** The health source name of the detector service (spec 059, FR-006). */
export const DETECTORS_SOURCE = "detectors";

export const groupKeyOf = (entity: string | null, sender: string, name: string): string =>
  entity ?? `${sender}/${name}`;

/** A health check that is down, as the alert service reads it from the health report. */
export interface DownCheck {
  /** The served id, `<source>:<monitor id>`. */
  readonly id: string;
  readonly source: string;
  readonly name: string;
  readonly entity: string | null;
}

export const isDetectorCheck = (c: Pick<DownCheck, "source">): boolean =>
  c.source === DETECTORS_SOURCE;

/** The group key a down check belongs under; null for a check that cannot join or open a group. */
export const checkGroupKey = (c: DownCheck): string | null =>
  c.entity ?? (isDetectorCheck(c) ? `${DETECTORS_SOURCE}/${c.name}` : null);

/** Down checks count as critical; detector checks as declared, which today is warning. */
export const checkSeverity = (c: Pick<DownCheck, "source">): AlertSeverity =>
  isDetectorCheck(c) ? "warning" : "critical";

export const maxSeverity = (all: readonly AlertSeverity[]): AlertSeverity | null =>
  all.reduce<AlertSeverity | null>(
    (best, s) => (best === null || SEVERITY_RANK[s] > SEVERITY_RANK[best] ? s : best),
    null,
  );

export const openGroupByKey = (
  groups: readonly AlertGroupRecord[],
  key: string,
): AlertGroupRecord | null => groups.find((g) => g.state === "open" && g.key === key) ?? null;

/**
 * Group severity: the highest of its firing alerts and its down member checks. Null when the group
 * has no firing alert and no down check, which is when it closes.
 */
export const groupSeverityOf = (
  firing: readonly Pick<AlertRecord, "severity">[],
  downChecks: readonly DownCheck[],
): AlertSeverity | null =>
  maxSeverity([...firing.map((a) => a.severity), ...downChecks.map(checkSeverity)]);

export interface CheckFold {
  /** Member checks per open group id, after the fold. Only groups whose members changed appear. */
  readonly members: ReadonlyMap<string, readonly string[]>;
  /** Down detector checks with no open group to join: each opens one. */
  readonly toOpen: readonly DownCheck[];
}

/**
 * Folds the current down checks into the open groups: a down check on an entity with an open
 * group is a member, and leaves when it is no longer down. A down check with no group does
 * nothing, except a `detectors` check, which asks for a group of its own.
 */
export const foldChecks = (
  groups: readonly AlertGroupRecord[],
  down: readonly DownCheck[],
): CheckFold => {
  const open = groups.filter((g) => g.state === "open");
  const byKey = new Map(open.map((g) => [g.key, g]));
  const next = new Map<string, string[]>(open.map((g) => [g.id, []]));
  const toOpen: DownCheck[] = [];
  for (const c of down) {
    const key = checkGroupKey(c);
    const g = key === null ? undefined : byKey.get(key);
    if (g) next.get(g.id)?.push(c.id);
    else if (isDetectorCheck(c) && key !== null) toOpen.push(c);
  }
  const members = new Map<string, readonly string[]>();
  for (const g of open) {
    const now = [...(next.get(g.id) ?? [])].sort();
    const before = [...g.memberChecks].sort();
    if (now.length !== before.length || now.some((id, i) => id !== before[i])) {
      members.set(g.id, now);
    }
  }
  return { members, toOpen };
};
