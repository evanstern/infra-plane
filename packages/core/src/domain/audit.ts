import { createHash } from "node:crypto";
import {
  AUDIT_KINDS,
  AUDIT_OUTCOMES,
  AUDIT_SURFACES,
  type AuditAuthz,
  type AuditGuard,
  type AuditKind,
  type AuditOutcome,
  type AuditSurface,
  type AuditVia,
  type Actor as ContractActor,
} from "@infra-plane/contracts";
import type { StoredRecord } from "../ports/record-store.js";

/** The shared actor shape lives in the contracts (spec 171 D3); the core uses it as is. */
export type Actor = ContractActor;

export {
  AUDIT_KINDS,
  AUDIT_OUTCOMES,
  AUDIT_SURFACES,
  type AuditAuthz,
  type AuditGuard,
  type AuditKind,
  type AuditOutcome,
  type AuditSurface,
  type AuditVia,
};
export const isAuditKind = (v: unknown): v is AuditKind =>
  (AUDIT_KINDS as readonly unknown[]).includes(v);
export const isAuditOutcome = (v: unknown): v is AuditOutcome =>
  (AUDIT_OUTCOMES as readonly unknown[]).includes(v);

export const isAuditSurface = (v: unknown): v is AuditSurface =>
  (AUDIT_SURFACES as readonly unknown[]).includes(v);

/** Every audit field except `hash`; the input to `computeHash`. */
export interface AuditBody extends StoredRecord {
  readonly seq: number;
  readonly at: Date;
  readonly actor: Actor;
  readonly surface: AuditSurface;
  readonly tool: string;
  readonly target: Readonly<Record<string, unknown>> | null;
  readonly args: unknown;
  readonly planId: string | null;
  readonly outcome: AuditOutcome;
  readonly reason: string | null;
  readonly prevHash: string;
  /**
   * Flat actor key for exact-match filtering (see `actorKeyOf`). Absent on entries written
   * before it existed; hashed like every other field when present.
   */
  readonly actorKey?: string;
  /** Target VM id for exact-match filtering; null when the call names no VM. Absent on old entries. */
  readonly vmid?: number | null;
  /** "read" or "change" (spec 101). Absent on old entries; hashed like every other field when present. */
  readonly kind?: AuditKind;
  /** "assistant" when the chat tool loop made the call for the actor. Absent on old entries. */
  readonly via?: AuditVia;
  /** Conversation of an assistant call. Absent on old entries and on calls outside a turn. */
  readonly conversationId?: string;
  /** Turn (answer id) of an assistant call. Absent likewise. */
  readonly turnId?: string;
  /** The authorization decision and the policy ids behind it; set on a decided call only. */
  readonly authz?: AuditAuthz;
  /** The turn's taint and guard verdicts; set on rows of a guarded turn only (spec 173 D7). */
  readonly guard?: AuditGuard;
}

/** `operator:<issuer>|<subject>`, `agent:<keyId>`, `system` or `anonymous`. */
export const actorKeyOf = (actor: Actor): string => {
  switch (actor.kind) {
    case "operator":
      return `operator:${actor.issuer}|${actor.subject}`;
    case "agent":
      return `agent:${actor.keyId}`;
    default:
      return actor.kind;
  }
};

export interface AuditEntry extends AuditBody {
  readonly hash: string;
}

export type ChainResult =
  | { readonly intact: true }
  | { readonly intact: false; readonly firstBrokenSeq: number; readonly reason: string };

export const GENESIS_HASH = "0".repeat(64);

/** JSON with recursively sorted keys, Dates as ISO strings, no whitespace. */
export const canonicalJson = (value: unknown): string => {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const parts = Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined && typeof obj[k] !== "function")
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
  return `{${parts.join(",")}}`;
};

/** SHA-256 hex over every field except `hash` and `version`. */
export const computeHash = (entry: AuditBody): string => {
  const { version: _version, ...rest } = entry as Record<string, unknown>;
  return createHash("sha256").update(canonicalJson(rest)).digest("hex");
};

export const verifyChain = (entries: readonly AuditEntry[]): ChainResult => {
  let prevHash = GENESIS_HASH;
  for (const [index, entry] of entries.entries()) {
    const broken = (reason: string): ChainResult => ({
      intact: false,
      firstBrokenSeq: index,
      reason,
    });
    if (entry.seq !== index) return broken(`expected seq ${index}, found ${entry.seq}`);
    if (entry.prevHash !== prevHash) return broken(`prevHash at seq ${index} breaks the chain`);
    const { hash, ...rest } = entry;
    if (computeHash(rest) !== hash) return broken(`hash at seq ${index} does not match content`);
    prevHash = hash;
  }
  return { intact: true };
};
