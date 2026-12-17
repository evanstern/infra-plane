// Research item record (spec 072 D5): an abstained answer the operator asked to track. Stored as
// the `research-item` record type; the Inbox's `research.open` kind lists the open ones.
import type { StoredRecord } from "../ports/record-store.js";

export const RESEARCH_SCHEMA_VERSION = 1 as const;
export const RESEARCH_SOURCES_MAX = 50;
export const RESEARCH_QUESTION_MAX = 1000;

export interface ResearchItemRecord extends StoredRecord {
  /** `urn:infra-plane:research:<uuid>`. */
  readonly id: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly schema: typeof RESEARCH_SCHEMA_VERSION;
  readonly state: "open";
  readonly conversationId: string;
  readonly question: string;
  /** The sources the question was routed to, by name. */
  readonly sourcesSearched: readonly string[];
  /** Why the answer abstained (an abstain reason code). */
  readonly abstainReason: string;
  /** The actor key of the operator who opened it. */
  readonly createdBy: string;
  /**
   * Every question the item holds, when it was opened from a retrospective knowledge-gap proposal
   * (spec 177 D7); `question` is the first. Absent on an item opened from one abstained answer.
   */
  readonly questions?: readonly string[];
}
