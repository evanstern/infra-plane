// State and finding rules (spec 045, research R5 and R6). Pure: results and thresholds in, a
// state or findings out. Thresholds come from the deployment file and default as research says.
import type { CheckState, FindingView } from "@infra-plane/contracts";
import { redactSecrets } from "../domain/redact.js";
import type { CheckResult, SourceCheck } from "../ports/check-source.js";
import type { Workload, WorkloadHealth } from "../ports/workload-runtime.js";

export interface HealthThresholds {
  /** Consecutive failed results that make a check down. */
  readonly downAfter: number;
  /** State changes within the last `FLAP_WINDOW` results that make a check flapping. */
  readonly flapChanges: number;
  /** A check is silent after this many intervals without a result. */
  readonly silentIntervals: number;
  /** Days of history with no failure that raise `never-fails`. */
  readonly neverFailsDays: number;
  readonly diskWarn: number;
  readonly diskCrit: number;
}

export const DEFAULT_THRESHOLDS: HealthThresholds = {
  downAfter: 2,
  flapChanges: 4,
  silentIntervals: 3,
  neverFailsDays: 30,
  diskWarn: 80,
  diskCrit: 90,
};

/** The number of newest results the flapping rule looks at. */
export const FLAP_WINDOW = 20;
/** Silence limit, in seconds, for a check whose interval is not known. */
export const SILENT_DEFAULT_SEC = 15 * 60;

const DAY_MS = 86_400_000;

export const resolveThresholds = (
  over: Partial<HealthThresholds> | undefined,
): HealthThresholds => ({ ...DEFAULT_THRESHOLDS, ...(over ?? {}) });

export interface CheckEvaluation {
  readonly state: CheckState;
  /** First result of the current run of that state; null when there is no result to say. */
  readonly since: Date | null;
}

/** The state of a check from its results (newest first). */
export const evaluateCheck = (
  results: readonly CheckResult[],
  intervalSec: number | null,
  now: Date,
  th: HealthThresholds,
): CheckEvaluation => {
  const newest = results[0];
  if (!newest) return { state: "silent", since: null };

  const silentAfterMs =
    (intervalSec === null ? SILENT_DEFAULT_SEC : intervalSec * th.silentIntervals) * 1000;
  if (now.getTime() - newest.at.getTime() > silentAfterMs) {
    return { state: "silent", since: new Date(newest.at.getTime() + silentAfterMs) };
  }

  let failRun = 0;
  while (results[failRun] && !results[failRun]?.success) failRun++;
  if (failRun >= th.downAfter) {
    return { state: "down", since: (results[failRun - 1] as CheckResult).at };
  }

  const window = results.slice(0, FLAP_WINDOW);
  let changes = 0;
  for (let i = 0; i + 1 < window.length; i++) {
    if (window[i]?.success !== window[i + 1]?.success) changes++;
  }
  if (changes >= th.flapChanges) {
    return { state: "flapping", since: (window[window.length - 1] as CheckResult).at };
  }

  // Up. A failure short of the down threshold is noise: the run starts at the newest success.
  let end = failRun;
  while (results[end + 1]?.success) end++;
  return { state: "up", since: results[end] ? (results[end] as CheckResult).at : null };
};

/** The state of a container from its runtime health (R5). */
export const containerState = (
  health: WorkloadHealth,
): { readonly state: "up" | "down"; readonly note: string | null } =>
  health === "unhealthy"
    ? { state: "down", note: "container health check failing" }
    : health === "starting"
      ? { state: "up", note: "container health check still starting" }
      : { state: "up", note: null };

const finding = (f: FindingView): FindingView => ({ ...f, reason: redactSecrets(f.reason) });

const span = (ms: number): string => {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 120) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`;
};

export interface CheckFindingInput {
  readonly check: SourceCheck;
  /** The served id, `<source>:<monitor id>`. */
  readonly checkId: string;
  readonly entity: string | null;
  readonly state: CheckState;
  /** The time the state was evaluated at. */
  readonly now: Date;
  readonly thresholds: HealthThresholds;
}

/**
 * Findings for one monitor check: `silent`, `never-fails` and `misconfigured`. The check port does
 * not expose a check's conditions, only the failed ones, so "its only condition is reachability" is
 * read from the kind: an `http` or `tcp` check (a status or a connection condition) with no failure
 * on record. A body or response-time condition on an http check is not visible here.
 */
export const sourceCheckFindings = (input: CheckFindingInput): FindingView[] => {
  const { check, checkId, entity, state, now, thresholds: th } = input;
  const out: FindingView[] = [];
  const newest = check.results[0];

  if (state === "silent") {
    out.push(
      finding({
        id: `silent:${checkId}`,
        kind: "silent",
        severity: "warning",
        entity,
        checkId,
        reason: newest
          ? `No result from ${check.name} for ${span(now.getTime() - newest.at.getTime())}.`
          : `${check.name} has never reported a result.`,
      }),
    );
  }

  const oldest = check.results[check.results.length - 1];
  if (
    oldest &&
    (check.kind === "http" || check.kind === "tcp") &&
    check.results.every((r) => r.success) &&
    now.getTime() - oldest.at.getTime() >= th.neverFailsDays * DAY_MS
  ) {
    out.push(
      finding({
        id: `never-fails:${checkId}`,
        kind: "never-fails",
        severity: "warning",
        entity,
        checkId,
        reason: `${check.name} has not failed in ${th.neverFailsDays} days and may only test that the service answers.`,
      }),
    );
  }

  const reasons: string[] = [];
  if (entity === null) reasons.push("it cannot be placed on a known host, VM or stack");
  if (
    check.results.length > 0 &&
    check.results.every((r) => r.error !== null && r.failedConditions.length === 0 && !r.success)
  ) {
    reasons.push("every recent result ended in an error before its conditions ran");
  }
  if (reasons.length > 0) {
    out.push(
      finding({
        id: `misconfigured:${checkId}`,
        kind: "misconfigured",
        severity: "warning",
        entity,
        checkId,
        reason: `${check.name} looks misconfigured: ${reasons.join(", and ")}.`,
      }),
    );
  }
  return out;
};

/** A disk-pressure finding for a host sample, or null below the warning threshold. */
export const diskFinding = (input: {
  readonly source: string;
  readonly name: string;
  readonly entity: string | null;
  readonly diskPct: number | null;
  readonly thresholds: HealthThresholds;
}): FindingView | null => {
  const { diskPct, thresholds: th } = input;
  if (diskPct === null || diskPct < th.diskWarn) return null;
  const severity = diskPct >= th.diskCrit ? "critical" : "warning";
  return finding({
    id: `disk-pressure:${input.source}:${input.name}`,
    kind: "disk-pressure",
    severity,
    entity: input.entity,
    checkId: null,
    reason: `Disk on ${input.name} is ${Math.round(diskPct * 10) / 10}% full.`,
  });
};

/** A logs-uncapped finding for a workload whose runtime says its logs have no size cap. */
export const logsUncappedFinding = (
  w: Pick<Workload, "host" | "id" | "name" | "stack" | "logCap">,
  checkId: string | null,
): FindingView | null =>
  w.logCap && w.logCap.maxBytes === null
    ? finding({
        id: `logs-uncapped:${w.host}/${w.id}`,
        kind: "logs-uncapped",
        severity: "warning",
        entity: `workload:${w.host}/${w.id}`,
        checkId,
        reason: `The logs of ${w.name} on ${w.host} have no size cap.`,
      })
    : null;
