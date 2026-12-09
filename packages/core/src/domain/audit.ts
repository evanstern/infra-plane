import { createHash } from "node:crypto";
import type { StoredRecord } from "../ports/record-store.js";

export type Actor =
  | { readonly kind: "operator"; readonly subject: string; readonly issuer: string }
  | { readonly kind: "agent"; readonly keyId: string }
  | { readonly kind: "anonymous" }
  | { readonly kind: "system" };

export type AuditOutcome = "allowed" | "refused" | "succeeded" | "failed" | "unknown";
export const AUDIT_OUTCOMES: readonly AuditOutcome[] = [
  "allowed",
  "refused",
  "succeeded",
  "failed",
  "unknown",
];
export const isAuditOutcome = (v: unknown): v is AuditOutcome =>
  AUDIT_OUTCOMES.includes(v as AuditOutcome);
export type AuditSurface = "ui" | "mcp" | "system";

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
