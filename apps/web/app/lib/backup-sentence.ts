// The one sentence on top of a Backups tab (spec 157): is the subject backed up and how often,
// when was the last backup and how big, when was a restore last proved. Pure: the same data and
// clock give the same words. The flags that need attention are said in words, not as badges.
import type { RestoreProofView, SubjectDetailView } from "@infra-plane/contracts";
import { formatBytes } from "@infra-plane/ui/components/ds/size-trend";
import { formatAgo } from "@infra-plane/ui/lib/format";

/** A stretch of the sentence; `strong` marks the figures the eye should land on. */
export interface SentencePart {
  text: string;
  strong?: boolean;
}

export interface BackupSentenceInput {
  subject: SubjectDetailView["subject"];
  state: SubjectDetailView["state"];
  recent: SubjectDetailView["recent"];
  proofs: RestoreProofView[];
  /** The latest drill's proof, when drills are read for this subject. */
  drillProof: { performedAt: string; outcome: "passed" | "failed" } | null;
  nowMs: number;
}

const s = (text: string): SentencePart => ({ text });
const strong = (text: string): SentencePart => ({ text, strong: true });

function newestProof(input: BackupSentenceInput) {
  let newest: { performedAt: string; outcome: "passed" | "failed" } | null = input.drillProof;
  for (const p of input.proofs) {
    if (newest === null || Date.parse(p.performedAt) > Date.parse(newest.performedAt)) newest = p;
  }
  return newest;
}

/** The sentence as parts, in reading order. */
export function backupSentence(input: BackupSentenceInput): SentencePart[] {
  const { subject, state, recent, nowMs } = input;
  const parts: SentencePart[] = [];
  const add = (...p: SentencePart[]) => {
    if (parts.length > 0) parts.push(s(" "));
    parts.push(...p);
  };

  // Is it backed up, and how often.
  const enabled = (state.jobs ?? []).filter((j) => j.enabled);
  if (subject.notBackedUp) {
    add(s(`Not backed up: ${subject.notBackedUp}.`));
  } else if (enabled.length === 1 && enabled[0]) {
    add(s("Backed up on a schedule: "), strong(enabled[0].schedule), s("."));
  } else if (enabled.length > 1) {
    add(s("Backed up on "), strong(`${enabled.length} schedules`), s("."));
  } else if (state.flags.includes("unscheduled")) {
    add(s("Not backed up on a schedule."));
  } else if (subject.intervalHours > 0) {
    add(s("A backup is expected every "), strong(`${subject.intervalHours} hours`), s("."));
  } else {
    add(s("No schedule is known."));
  }

  // The last backup, and how big.
  const last = recent[0] ?? state.newest;
  if (!last) {
    add(s("No backup has been seen."));
  } else if (last.outcome === "in-progress") {
    add(s("A backup is running now."));
  } else if (last.outcome === "failed") {
    add(s("The last backup failed "), strong(formatAgo(last.at, nowMs)), s("."));
  } else {
    add(
      s("The last backup is from "),
      strong(formatAgo(last.at, nowMs)),
      ...(last.sizeBytes === null ? [] : [s(", "), strong(formatBytes(last.sizeBytes))]),
      s("."),
    );
  }

  // When a restore was last proved.
  const proof = newestProof(input);
  if (!proof) {
    add(s("No restore has been proved yet."));
  } else if (proof.outcome === "failed") {
    add(s("The last restore proof failed "), strong(formatAgo(proof.performedAt, nowMs)), s("."));
  } else {
    add(s("A restore was last proved "), strong(formatAgo(proof.performedAt, nowMs)), s("."));
  }

  // What needs attention, in words.
  if (state.flags.includes("verification-failed"))
    add(s("The store's check of the last backup failed."));
  if (state.flags.includes("overdue")) add(s("The last backup is overdue."));
  if (state.flags.includes("size-drop"))
    add(s("The last backup is much smaller than the ones before it."));
  if (state.flags.includes("proof-stale")) add(s("The last restore proof is old."));
  if (state.flags.includes("restore-failed") && proof?.outcome !== "failed")
    add(s("A restore of this subject failed."));
  if (state.stale) add(s("A backup source could not be reached, so this may be out of date."));
  return parts;
}

/** The sentence as plain text. */
export const sentenceText = (parts: readonly SentencePart[]): string =>
  parts.map((p) => p.text).join("");
