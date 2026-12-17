// Retrospective miners (spec 177 D1). A miner reads a window of audit rows and finds a pattern in
// code; the runner owns windowing, de-dup, wording, screening and filing. Miners are pure over the
// rows they are given plus read-only lookups: they never write and never accept anything.
import type { CreateEvalDraftRequest } from "@infra-plane/contracts";
import type { AuditEntry } from "../../domain/audit.js";
import type { RecordType, StoredRecord } from "../../ports/record-store.js";

/** One audit row a finding rests on: its sequence number and chain hash. */
export interface EvidenceRef {
  readonly seq: number;
  readonly hash: string;
}

/** The rows of one run: verified against the chain, oldest first, `fromSeq..toSeq` inclusive. */
export interface AuditWindow {
  readonly rows: readonly AuditEntry[];
  readonly fromSeq: number;
  readonly toSeq: number;
  readonly from: Date;
  readonly to: Date;
}

/** Read-only record lookups a miner may make. There is no write here by construction. */
export interface ReadOnlyRecords {
  get<T extends StoredRecord>(type: RecordType, id: string): Promise<T | null>;
}

export interface MinerContext {
  readonly now: Date;
  readonly records: ReadOnlyRecords;
  /** A group of this many questions becomes a knowledge-gap finding (IP_RETRO_GAP_MIN_QUESTIONS). */
  readonly gapMinQuestions: number;
  /** Minutes after a change within which a resolved alert counts as fixed by it (default 60). */
  readonly lessonFixWindowMin?: number;
  /** Repeats of one fix before the lessons miner proposes it (default 3). */
  readonly lessonMinRepeats?: number;
  /** Minutes of quiet that end an operator's session (IP_RETRO_RUNBOOK_GAP_MIN, default 30). */
  readonly runbookGapMin?: number;
  /** Shortest repeated sequence worth a draft runbook (IP_RETRO_RUNBOOK_MIN_LEN, default 3). */
  readonly runbookMinLen?: number;
  /** Sessions a sequence must repeat in (IP_RETRO_RUNBOOK_MIN_COUNT, default 3). */
  readonly runbookMinCount?: number;
  /** Denials of one request before a missing-permit hint (IP_RETRO_HINT_DENY_MIN, default 5). */
  readonly hintDenyMin?: number;
  /** Unchanged approvals before an autonomy-candidate hint (IP_RETRO_HINT_APPROVE_MIN, default 10). */
  readonly hintApproveMin?: number;
  /**
   * Checks a Cedar snippet against the generated schema (spec 184 D4); true when it is valid.
   * Absent: no snippet can be verified, so a hint carries its text only.
   */
  readonly validatePolicy?: (cedar: string) => boolean | Promise<boolean>;
  /** Succeeded runs of one operation with the same input value (IP_RETRO_MEMORY_MIN_REPEATS, default 4). */
  readonly memoryMinRepeats?: number;
  /** Declined plans of one operation on one target (IP_RETRO_MEMORY_DECLINE_MIN, default 3). */
  readonly memoryDeclineMin?: number;
  /** Runs in one weekday and hour bucket (IP_RETRO_MEMORY_ROUTINE_MIN, default 3). */
  readonly memoryRoutineMin?: number;
  /** Days the run reads back (IP_RETRO_WINDOW_DAYS); the routine-time pattern needs at least 21. */
  readonly windowDays?: number;
  /** IANA zone the routine-time pattern reads weekdays and hours in (IP_TIMEZONE); default UTC. */
  readonly timeZone?: string;
  /**
   * Whether an operation id may be a runbook cell (the registry's own rule). Absent: any audit
   * tool name that is a plain operation id (no dot) may.
   */
  readonly cellTool?: (tool: string) => boolean;
  /** The cell tool ids of every existing runbook, in order, one list each. Absent: none exist. */
  readonly runbookCellTools?: () => Promise<readonly (readonly string[])[]>;
  /**
   * True when the turn was a tainted one (spec 173). Absent until the guard is wired: nothing is
   * then tainted by its turn.
   */
  readonly turnTainted?: (turnId: string) => boolean | Promise<boolean>;
}

/** Code-built facts only: scalars and lists of scalars. The model words a finding from these. */
export type FactValue = string | number | boolean | readonly (string | number | boolean)[];
export type Facts = Readonly<Record<string, FactValue>>;

/** What accepting a proposal does. Built by the miner from stored records, never by the model. */
export type ProposalAction =
  | {
      readonly kind: "research-item";
      readonly conversationId: string;
      readonly question: string;
      readonly questions: readonly string[];
      readonly sourcesSearched: readonly string[];
      readonly abstainReason: string;
    }
  | { readonly kind: "eval-case-draft"; readonly request: CreateEvalDraftRequest }
  /**
   * A lesson drafted from a repeated fix (spec 182 D4). Accepting opens the lesson capture review
   * prefilled with it; it never writes the lesson. `citations` are the audit seqs it rests on.
   */
  | {
      readonly kind: "lesson-draft";
      readonly title: string;
      readonly body: string;
      readonly tags: readonly string[];
      readonly citations: readonly number[];
    }
  /**
   * A draft runbook from a sequence an operator keeps repeating (spec 183 D5). Accepting opens the
   * Runbook change capture review prefilled with it; only the operator's confirmation there opens
   * the draft pull request. `citations` are the audit seqs it rests on.
   */
  | {
      readonly kind: "runbook-draft";
      /** Suggested `runbooks/<slug>.md`. */
      readonly path: string;
      readonly title: string;
      /** The whole new file, built by code in the ADR-0074 cell syntax. */
      readonly markdown: string;
      readonly citations: readonly number[];
    }
  /**
   * A policy hint (spec 184 D4). Accepting only marks it noted and shows the snippet for the
   * operator to copy; no code path turns a hint into a policy write. `cedar` is empty when the
   * snippet failed schema validation (or none could be checked): the finding is text only then.
   */
  | {
      readonly kind: "policy-hint";
      readonly hint: "missing-permit" | "autonomy-candidate";
      readonly cedar: string;
      readonly explanation: string;
    }
  /**
   * A stable fact for the memory wiki (spec 185 D3). Filing it creates a PENDING note through the
   * memory service; nothing here or in the runner accepts it. `tags` are `retro`, the pattern name
   * and `retro-key:<key>`. The pending note's id is the proposal's `resultId`.
   */
  | {
      readonly kind: "memory-note";
      readonly title: string;
      readonly body: string;
      readonly tags: readonly string[];
    };

/** The fixed-template wording of a proposal, and the action accepting it takes. */
export interface ProposalDraft {
  readonly title: string;
  readonly body: string;
  readonly action: ProposalAction;
}

export interface Finding {
  /** The proposal's family, for example `knowledge-gap` or `eval-case`. */
  readonly kind: string;
  /** Stable de-dup key: the same pattern in a later run has the same key. */
  readonly key: string;
  /** At least one audit row. */
  readonly evidence: readonly EvidenceRef[];
  readonly facts: Facts;
  readonly tainted: boolean;
  readonly proposal: ProposalDraft;
}

export interface RetrospectiveMiner {
  readonly id: string;
  /** One line for Settings and the docs: what the miner looks for. */
  readonly describe: string;
  mine(window: AuditWindow, ctx: MinerContext): Promise<readonly Finding[]> | readonly Finding[];
}
