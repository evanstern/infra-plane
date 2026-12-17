// Audit entries on the wire (GET /api/audit, GET /api/plans/:id trail, POST /api/audit/verify).
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { auditGuardSchema } from "./guard.js";

/**
 * `input_required` is an MCP multi round-trip hop (spec 175 D5): the upstream asked the caller for
 * more input and the call is not finished; the caller's retry is a separate row.
 */
export const AUDIT_OUTCOMES = [
  "allowed",
  "refused",
  "succeeded",
  "failed",
  "unknown",
  "input_required",
] as const;
export const AUDIT_SURFACES = ["ui", "mcp", "system", "gateway"] as const;
/** What a call acted on behalf of; "assistant" is the chat tool loop (ADR-0023). */
export const AUDIT_VIA = ["assistant"] as const;
export const auditViaSchema = z.enum(AUDIT_VIA);
export type AuditVia = z.infer<typeof auditViaSchema>;
/** Whether a call only looked ("read") or changed, decided or was refused a change ("change"). */
export const AUDIT_KINDS = ["read", "change"] as const;
export const auditKindSchema = z.enum(AUDIT_KINDS);
export type AuditKind = z.infer<typeof auditKindSchema>;
export const auditOutcomeSchema = z.enum(AUDIT_OUTCOMES);
export const auditSurfaceSchema = z.enum(AUDIT_SURFACES);
export type AuditOutcome = z.infer<typeof auditOutcomeSchema>;
export type AuditSurface = z.infer<typeof auditSurfaceSchema>;

/** The authorization decision of a call and the policies that made it (ADR-0133 decision 8). */
export const auditAuthzSchema = z.object({
  decision: z.enum(["allow", "deny"]),
  policyIds: z.array(z.string()),
});
export type AuditAuthz = z.infer<typeof auditAuthzSchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  version: z.number(),
  createdAt: z.string(),
  seq: z.number(),
  at: z.string(),
  actor: actorSchema,
  surface: auditSurfaceSchema,
  tool: z.string(),
  target: z.record(z.string(), z.unknown()).nullable(),
  args: z.unknown(),
  planId: z.string().nullable(),
  outcome: auditOutcomeSchema,
  reason: z.string().nullable(),
  prevHash: z.string(),
  /** Absent on entries written before it existed. */
  actorKey: z.string().optional(),
  /** Null when the call names no VM; absent on old entries. */
  vmid: z.number().nullable().optional(),
  /** "read" or "change" (spec 101); absent on entries written before it existed. */
  kind: auditKindSchema.optional(),
  /** Set on calls the chat assistant made for the actor; absent on every other entry. */
  via: auditViaSchema.optional(),
  /** The conversation and turn (answer id) of an assistant call; absent otherwise. */
  conversationId: z.string().optional(),
  turnId: z.string().optional(),
  /** Set on a decided operation or gateway call; absent on every other entry. */
  authz: auditAuthzSchema.optional(),
  /** The turn's taint and guard verdicts; set on rows of a guarded turn only (spec 173 D7). */
  guard: auditGuardSchema.optional(),
  hash: z.string(),
});
export type AuditEntryView = z.infer<typeof auditEntrySchema>;

export const auditPageSchema = z.object({
  entries: z.array(auditEntrySchema),
  nextCursor: z.string().nullable(),
});
export type AuditPage = z.infer<typeof auditPageSchema>;

export const verifyResultSchema = z.discriminatedUnion("intact", [
  z.object({ intact: z.literal(true) }),
  z.object({ intact: z.literal(false), firstBrokenSeq: z.number(), reason: z.string() }),
]);
export type VerifyResult = z.infer<typeof verifyResultSchema>;

/** GET /api/audit. Query values are strings; the audit service checks their values. */
export const auditQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  actor: z.string().optional(),
  vmid: z.string().optional(),
  outcome: z.string().optional(),
  planId: z.string().optional(),
  /** Exact match on the entry's surface (ui, mcp, system, gateway). */
  surface: z.string().optional(),
  /** Exact match on the entry's kind (read, change); old entries carry none. */
  kind: z.string().optional(),
  cursor: z.string().optional(),
});
export type AuditQueryRequest = z.infer<typeof auditQuerySchema>;
