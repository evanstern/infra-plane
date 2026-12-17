// The retrospective run record (spec 177 D3, D6): one per run, holding the window it read, the
// chain anchor the next run starts from, and its proposals with their state. Timestamps other than
// `createdAt` are ISO strings, because stores revive only `createdAt` as a Date.
import type { StoredRecord } from "../../ports/record-store.js";
import type { EvidenceRef, Facts, ProposalAction } from "./types.js";

export const RETRO_SCHEMA_VERSION = 1 as const;
/** A key decided in an earlier run is not proposed again for this long (D6). */
export const RETRO_DEDUP_DAYS = 90;

export type RetroProposalState = "open" | "accepted" | "dismissed";

export interface RetroProposal {
  /** Unique within the run. */
  readonly id: string;
  readonly key: string;
  readonly minerId: string;
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  /** Who worded it: the draft model role, or the fixed template. */
  readonly wording: "model" | "template";
  /** True when an evidence row was in a tainted turn or the wording was flagged (D5). */
  readonly tainted: boolean;
  readonly taintReasons: readonly string[];
  /** A memory note the guard held back (spec 185 D5): Dismiss (the note's Drop) is the only choice. */
  readonly blocked?: boolean;
  readonly evidence: readonly EvidenceRef[];
  readonly facts: Facts;
  readonly action: ProposalAction;
  readonly state: RetroProposalState;
  readonly decidedAt: string | null;
  readonly decidedBy: string | null;
  /** How many evidence rows the proposal had when it was decided (for the "doubles" rule). */
  readonly evidenceAtDecision: number | null;
  /** What accepting made: the research item or eval draft id. */
  readonly resultId: string | null;
}

export interface RetroRunRecord extends StoredRecord {
  readonly schema: typeof RETRO_SCHEMA_VERSION;
  readonly updatedAt: string;
  readonly trigger: "schedule" | "manual";
  readonly miners: readonly string[];
  /** `stopped`: the audit chain did not verify, so nothing was proposed. */
  readonly state: "complete" | "stopped";
  readonly reason: string | null;
  readonly windowFrom: string;
  readonly windowTo: string;
  readonly rowsRead: number;
  /** The first and last seq read; null when the window held no rows. */
  readonly fromSeq: number | null;
  /** The chain anchor after this run: the last row verified so far (carried over when no rows). */
  readonly toSeq: number | null;
  readonly toHash: string | null;
  readonly found: number;
  readonly deduped: number;
  readonly capped: number;
  /** Findings dropped before filing, by reason, for example `lessons: capture-off` (spec 182 D4). */
  readonly skipped?: Readonly<Record<string, number>>;
  readonly proposals: readonly RetroProposal[];
}
