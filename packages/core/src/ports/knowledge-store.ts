// Knowledge-store port (specs/072-knowledge-capture, D3; ADR-0011 decision 8): where lessons and
// decisions are born. Akashic is the first adapter. A record's id is its URN; the adapter maps it
// to its engine's native id. Adapters throw only PortError and never put a credential in a message.
import type { KnowledgeRecord, KnowledgeType } from "../domain/knowledge.js";

export interface KnowledgeStoreCapabilities {
  /** false: the store is read-only, and `put` and `delete` throw Unsupported. */
  readonly write: boolean;
  /** The record types the store can hold. */
  readonly types: readonly KnowledgeType[];
}

export interface KnowledgeStorePort {
  /** The name from configuration. */
  readonly name: string;
  readonly kind: string;
  capabilities(): KnowledgeStoreCapabilities;
  /** Writes a new record. Throws Exists when the URN is taken. Returns the record as stored. */
  put(record: KnowledgeRecord, deadline: Date): Promise<KnowledgeRecord>;
  /** Null when no record has this URN. */
  get(urn: string, deadline: Date): Promise<KnowledgeRecord | null>;
  /** True when a record was removed; false when none had this URN. */
  delete(urn: string, deadline: Date): Promise<boolean>;
}
