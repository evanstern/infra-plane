// Backup subjects, flags and size trend (spec 030, research R5 and R6). Pure functions: no I/O,
// no clock; the caller passes `now`.
import { BACKUP_FLAGS, type BackupFlag } from "@infra-plane/contracts";
import type { SubjectKey } from "../ports/backup-source.js";
import { asDate, type RestoreProof } from "./restore-proof.js";

export type { BackupFlag };

export type SubjectKind = "vm" | "service";
export type SubjectOrigin = "inventory" | "declared" | "undeclared" | "orphaned";

export interface Subject {
  readonly key: SubjectKey;
  readonly kind: SubjectKind;
  readonly name: string;
  readonly intervalHours: number;
  readonly graceRatio: number;
  /** The reason, when declared "not backed up on purpose". */
  readonly notBackedUp: string | null;
  readonly origin: SubjectOrigin;
}

export interface Verification {
  readonly state: "verified" | "failed" | "unverified" | "pending";
  readonly reason: string | null;
  readonly checkedAt: Date | null;
}

/** A backup as read from a source this pass; never stored. */
export interface Backup {
  readonly id: string;
  readonly sourceName: string;
  readonly subject: SubjectKey;
  readonly at: Date;
  readonly outcome: "ok" | "failed" | "in-progress";
  readonly sizeBytes: number | null;
  readonly verification: Verification;
}

/** The declared list (research R5), already validated by the server's config loader. */
export interface SubjectsConfig {
  readonly defaults: { readonly intervalHours: number; readonly graceRatio: number };
  readonly services: readonly {
    readonly name: string;
    readonly intervalHours?: number;
    readonly notBackedUp?: string;
  }[];
}

export const DEFAULT_SUBJECTS_CONFIG: SubjectsConfig = {
  defaults: { intervalHours: 24, graceRatio: 0.5 },
  services: [],
};

export const RECENT_LIMIT = 20;
export const TREND_LIMIT = 10;
/** Successful backups needed before the size-drop rule applies. */
export const SIZE_DROP_MIN_PRIOR = 3;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const KEY_RE = /^(vm:[1-9][0-9]*|service:.+)$/;

export const parseSubjectKey = (s: string): SubjectKey | null =>
  KEY_RE.test(s) ? (s as SubjectKey) : null;

export const subjectKeyOf = (kind: SubjectKind, nameOrId: string | number): SubjectKey =>
  `${kind}:${nameOrId}` as SubjectKey;

// ---------------------------------------------------------------------------- subjects

export interface BuildSubjectsInput {
  /** VMs of the last inventory read. */
  readonly vms: readonly { readonly vmid: number; readonly name: string }[];
  /** False before the inventory has had a good read: no VM is then called orphaned. */
  readonly inventoryKnown: boolean;
  readonly config: SubjectsConfig;
  /** Every backup the sources hold; only the subject key is read. */
  readonly backups: readonly { readonly subject: SubjectKey }[];
}

/**
 * Inventory VMs, then declared services, then `undeclared` services and `orphaned` VMs seen only
 * in backups. A VM and a service of one name stay apart because the key carries the kind.
 */
export const buildSubjects = (input: BuildSubjectsInput): Subject[] => {
  const { defaults } = input.config;
  const out = new Map<SubjectKey, Subject>();
  for (const vm of input.vms) {
    const key = subjectKeyOf("vm", vm.vmid);
    out.set(key, {
      key,
      kind: "vm",
      name: vm.name,
      intervalHours: defaults.intervalHours,
      graceRatio: defaults.graceRatio,
      notBackedUp: null,
      origin: "inventory",
    });
  }
  for (const svc of input.config.services) {
    const key = subjectKeyOf("service", svc.name);
    out.set(key, {
      key,
      kind: "service",
      name: svc.name,
      intervalHours: svc.intervalHours ?? defaults.intervalHours,
      graceRatio: defaults.graceRatio,
      notBackedUp: svc.notBackedUp ?? null,
      origin: "declared",
    });
  }
  for (const b of input.backups) {
    if (out.has(b.subject)) continue;
    const colon = b.subject.indexOf(":");
    const kind = b.subject.slice(0, colon) as SubjectKind;
    const rest = b.subject.slice(colon + 1);
    if (kind === "vm" && !input.inventoryKnown) continue;
    out.set(b.subject, {
      key: b.subject,
      kind,
      name: kind === "vm" ? `VM ${rest}` : rest,
      intervalHours: defaults.intervalHours,
      graceRatio: defaults.graceRatio,
      notBackedUp: null,
      origin: kind === "vm" ? "orphaned" : "undeclared",
    });
  }
  return [...out.values()];
};

// ------------------------------------------------------------------------------ proofs

export interface ProofSummary<P extends RestoreProof = RestoreProof> {
  readonly newestPassed: P | null;
  readonly newest: P | null;
  readonly ageDays: number | null;
}

const proofOrder = (a: RestoreProof, b: RestoreProof): number =>
  asDate(b.performedAt).getTime() - asDate(a.performedAt).getTime() ||
  asDate(b.createdAt).getTime() - asDate(a.createdAt).getTime();

const rawAgeDays = (p: RestoreProof, now: Date): number =>
  (now.getTime() - asDate(p.performedAt).getTime()) / DAY_MS;

export const summarizeProofs = <P extends RestoreProof>(
  proofs: readonly P[],
  now: Date,
): ProofSummary<P> => {
  const sorted = [...proofs].sort(proofOrder);
  const newestPassed = sorted.find((p) => p.outcome === "passed") ?? null;
  return {
    newestPassed,
    newest: sorted[0] ?? null,
    ageDays: newestPassed === null ? null : Math.max(0, Math.floor(rawAgeDays(newestPassed, now))),
  };
};

// ------------------------------------------------------------------------------ backups

const byNewest = (a: Backup, b: Backup): number => b.at.getTime() - a.at.getTime();

/** Successful backups with a known size, newest first. */
const sizedSuccesses = (backups: readonly Backup[]): Backup[] =>
  backups.filter((b) => b.outcome === "ok" && b.sizeBytes !== null).sort(byNewest);

/** Sizes of up to 10 recent successful backups, oldest first (FR-014). */
export const sizeTrendOf = (backups: readonly Backup[]): number[] =>
  sizedSuccesses(backups)
    .slice(0, TREND_LIMIT)
    .map((b) => b.sizeBytes as number)
    .reverse();

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[mid] as number)
    : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

/** Newest successful backup below half the median of up to 10 previous ones; needs 3 of them. */
const hasSizeDrop = (backups: readonly Backup[]): boolean => {
  const [newest, ...prior] = sizedSuccesses(backups);
  const previous = prior.slice(0, TREND_LIMIT);
  if (!newest || previous.length < SIZE_DROP_MIN_PRIOR) return false;
  return (newest.sizeBytes as number) < median(previous.map((b) => b.sizeBytes as number)) / 2;
};

// -------------------------------------------------------------------------------- flags

/** A scheduled job that lists a subject, as served (spec 109). */
export interface SubjectJob {
  readonly id: string;
  readonly sourceName: string;
  readonly enabled: boolean;
  readonly schedule: string;
  readonly storage: string | null;
  readonly retention: string | null;
  readonly selection: "all" | "list" | "pool" | "other";
}

export interface SubjectStateInput<P extends RestoreProof = RestoreProof> {
  readonly subject: Subject;
  /** Every backup of this subject, from every source, in any order. */
  readonly backups: readonly Backup[];
  readonly proofs: readonly P[];
  readonly now: Date;
  readonly proofMaxAgeDays: number;
  /** True when a source contributing to the subject is unreachable. */
  readonly stale: boolean;
  /** Spec 109: the jobs that list the subject. Absent: none. */
  readonly jobs?: readonly SubjectJob[];
  /** Spec 109: schedules are known and no enabled job covers the subject. Absent: false. */
  readonly unscheduled?: boolean;
}

export interface SubjectState<P extends RestoreProof = RestoreProof> {
  readonly subject: Subject;
  readonly newest: Backup | null;
  readonly recent: readonly Backup[];
  readonly sizeTrend: readonly number[];
  readonly proof: ProofSummary<P>;
  /** Spec 109: the jobs that list the subject; empty when none are known. */
  readonly jobs: readonly SubjectJob[];
  readonly flags: readonly BackupFlag[];
  readonly stale: boolean;
}

/**
 * Flags per research R6, most severe first. "Unverified" is not a flag.
 *
 * - A subject has a backup only when a source holds a successful one: failed runs and
 *   in-progress backups do not count.
 * - A `notBackedUp` service with no backup carries no flag at all.
 * - An `undeclared` or `orphaned` subject is never a gap (FR-011): only a failed verification
 *   flags it.
 */
const flagsFor = (input: SubjectStateInput, proof: ProofSummary): BackupFlag[] => {
  const { subject, backups, now } = input;
  const ok = backups.filter((b) => b.outcome === "ok").sort(byNewest);
  const newestOk = ok[0] ?? null;
  const flags = new Set<BackupFlag>();

  if (newestOk?.verification.state === "failed") flags.add("verification-failed");
  if (subject.origin === "undeclared" || subject.origin === "orphaned") {
    return BACKUP_FLAGS.filter((f) => flags.has(f));
  }
  if (newestOk === null && subject.notBackedUp !== null) return [];

  // Spec 109: only a VM can be unscheduled; a service has no job to be left out of.
  if (input.unscheduled === true && subject.kind === "vm") flags.add("unscheduled");
  if (newestOk === null) flags.add("no-backup");
  if (proof.newest?.outcome === "failed") flags.add("restore-failed");
  if (
    newestOk !== null &&
    now.getTime() - newestOk.at.getTime() >
      subject.intervalHours * HOUR_MS * (1 + subject.graceRatio)
  ) {
    flags.add("overdue");
  }
  if (hasSizeDrop(backups)) flags.add("size-drop");
  if (proof.newestPassed === null) flags.add("unproven");
  else if (rawAgeDays(proof.newestPassed, now) > input.proofMaxAgeDays) flags.add("proof-stale");
  return BACKUP_FLAGS.filter((f) => flags.has(f));
};

export const computeSubjectState = <P extends RestoreProof = RestoreProof>(
  input: SubjectStateInput<P>,
): SubjectState<P> => {
  const newestFirst = [...input.backups].sort(byNewest);
  const proof = summarizeProofs(input.proofs, input.now);
  return {
    subject: input.subject,
    newest: newestFirst.find((b) => b.outcome !== "in-progress") ?? null,
    recent: newestFirst.slice(0, RECENT_LIMIT),
    sizeTrend: sizeTrendOf(input.backups),
    proof,
    jobs: input.jobs ?? [],
    flags: flagsFor(input, proof),
    stale: input.stale,
  };
};

/** Flagged subjects first, most severe first (FR-015); then more flags; then by key. */
export const compareSubjectStates = (a: SubjectState, b: SubjectState): number => {
  const rank = (s: SubjectState): number =>
    s.flags[0] === undefined ? BACKUP_FLAGS.length : BACKUP_FLAGS.indexOf(s.flags[0]);
  return (
    rank(a) - rank(b) ||
    b.flags.length - a.flags.length ||
    (a.subject.key < b.subject.key ? -1 : a.subject.key > b.subject.key ? 1 : 0)
  );
};
