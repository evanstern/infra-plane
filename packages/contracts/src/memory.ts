// The memory wiki on the wire (spec 179, ADR-0134): the note, its provenance, the states a note
// moves through and the shapes the operator-only API speaks. A note is short markdown the
// assistant proposed; only an operator accepts it, and only accepted notes are ever read back.
import { z } from "zod";
import { type GuardVerdict, guardVerdictSchema } from "./guard.js";

export const MEMORY_STATES = ["pending", "accepted", "expired"] as const;
export const memoryStateSchema = z.enum(MEMORY_STATES);
export type MemoryState = z.infer<typeof memoryStateSchema>;

export const MEMORY_TITLE_MAX = 120;
export const MEMORY_BODY_MAX = 2000;
export const MEMORY_TAGS_MAX = 8;
export const MEMORY_TAG_MAX = 40;
/** Undo of an accept or a drop is offered for 15 minutes (ADR-0051, spec 179 D5). */
export const MEMORY_UNDO_WINDOW_MS = 15 * 60_000;
/** An accepted note expires this many days after it was accepted unless IP_MEMORY_TTL_DAYS says otherwise. */
export const MEMORY_DEFAULT_TTL_DAYS = 180;
/** The memory.expiring Inbox item lists notes expiring within this many days (D6). */
export const MEMORY_EXPIRING_DAYS = 14;

/** A ulid: 26 characters of Crockford base32, safe as a file name. */
export const MEMORY_ID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export const MEMORY_PROPOSER_KINDS = ["operator", "assistant", "agent", "miner"] as const;
export const memoryProposerSchema = z.object({
  kind: z.enum(MEMORY_PROPOSER_KINDS),
  id: z.string().min(1).max(200),
});
export type MemoryProposer = z.infer<typeof memoryProposerSchema>;

export const memoryAuditRefSchema = z.object({
  seq: z.number().int().min(0),
  hash: z.string().min(1).max(200),
});
export type MemoryAuditRef = z.infer<typeof memoryAuditRefSchema>;

export const memoryProvenanceSchema = z.object({
  proposer: memoryProposerSchema,
  conversationId: z.string().max(200).optional(),
  turnId: z.string().max(200).optional(),
  /** The audit rows the note cites, by sequence number and hash. */
  auditSeqs: z.array(memoryAuditRefSchema).max(50),
  /** True when the turn was tainted or the guard flagged or blocked the proposal (D4). */
  tainted: z.boolean(),
  /** What the guard said about the proposal: reasons only matter when tainted. */
  verdicts: z.array(guardVerdictSchema).max(20),
});
export type MemoryProvenance = z.infer<typeof memoryProvenanceSchema>;

const iso = z.string().min(1);

export const memoryNoteSchema = z.object({
  id: z.string().regex(MEMORY_ID_RE),
  state: memoryStateSchema,
  title: z.string().min(1).max(MEMORY_TITLE_MAX),
  body: z.string().min(1).max(MEMORY_BODY_MAX),
  tags: z.array(z.string().min(1).max(MEMORY_TAG_MAX)).max(MEMORY_TAGS_MAX),
  createdAt: iso,
  acceptedAt: iso.optional(),
  acceptedBy: z.string().max(200).optional(),
  /** Set when the note is accepted; null while it is pending. */
  expiresAt: iso.nullable(),
  provenance: memoryProvenanceSchema,
  /** Starts at 1 and goes up by one on every change; the citation version. */
  version: z.number().int().min(1),
});
export type MemoryNote = z.infer<typeof memoryNoteSchema>;

/** What a proposer supplies; the service fills the rest. */
export const memoryDraftSchema = z.object({
  title: z.string().trim().min(1).max(MEMORY_TITLE_MAX),
  body: z.string().trim().min(1).max(MEMORY_BODY_MAX),
  tags: z.array(z.string().trim().min(1).max(MEMORY_TAG_MAX)).max(MEMORY_TAGS_MAX).default([]),
});
export type MemoryDraft = z.infer<typeof memoryDraftSchema>;

/** A note's guard standing, as the Inbox and the page word it. */
export type MemoryReview = "clean" | "needs-review" | "blocked";

export const worstMemoryVerdict = (verdicts: readonly GuardVerdict[]): "pass" | "flag" | "block" =>
  verdicts.some((v) => v.decision === "block")
    ? "block"
    : verdicts.some((v) => v.decision === "flag")
      ? "flag"
      : "pass";

/** `blocked`: drop only. `needs-review`: tainted or flagged, Open before Accept. */
export const memoryReviewOf = (n: Pick<MemoryNote, "provenance">): MemoryReview => {
  if (worstMemoryVerdict(n.provenance.verdicts) === "block") return "blocked";
  return n.provenance.tainted ? "needs-review" : "clean";
};

// ---- API shapes -------------------------------------------------------------------------

export const memoryUndoSchema = z.object({
  token: z.string().min(1).max(200),
  /** When Undo stops being offered. */
  until: iso,
});
export type MemoryUndo = z.infer<typeof memoryUndoSchema>;

export const memoryChangeSchema = z.object({
  /** The note after the change; null after a drop. */
  note: memoryNoteSchema.nullable(),
  /** The note's id, always. */
  id: z.string().regex(MEMORY_ID_RE),
  undo: memoryUndoSchema.nullable(),
});
export type MemoryChange = z.infer<typeof memoryChangeSchema>;

/** POST /api/memory/notes: the filed note and how the guard saw it. */
export const memoryCreatedSchema = z.object({
  note: memoryNoteSchema,
  review: z.enum(["clean", "needs-review", "blocked"]),
});
export type MemoryCreated = z.infer<typeof memoryCreatedSchema>;

export const memoryListResponseSchema = z.object({
  enabled: z.boolean(),
  items: z.array(memoryNoteSchema),
  nextCursor: z.string().nullable(),
});
export type MemoryListResponse = z.infer<typeof memoryListResponseSchema>;

export const memoryCreateBodySchema = memoryDraftSchema.strict();
export const memoryAcceptBodySchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    /** The operator's statement that the full note and its provenance were opened. */
    opened: z.boolean().optional(),
  })
  .strict();
export const memoryDropBodySchema = z.object({ expectedVersion: z.number().int().min(1) }).strict();
export const memoryRenewBodySchema = z
  .object({ expectedVersion: z.number().int().min(1) })
  .strict();
export const memoryUndoBodySchema = z.object({ token: z.string().min(1).max(200) }).strict();

/** Settings, read only (D7): the adapter, where it lives and counts. */
export const memoryStatusSchema = z.object({
  enabled: z.boolean(),
  adapter: z.string().nullable(),
  /** Directory of the git adapter. */
  location: z.string().nullable(),
  /** Remote URL with any credentials removed. */
  remote: z.string().nullable(),
  push: z.boolean(),
  lastCommit: z.object({ id: z.string(), at: z.string(), subject: z.string() }).nullable(),
  counts: z.object({ pending: z.number(), accepted: z.number(), expired: z.number() }),
  ttlDays: z.number(),
});
export type MemoryStatus = z.infer<typeof memoryStatusSchema>;

/** Inbox kinds (D5, D6). */
export const MEMORY_INBOX_KINDS = ["memory.proposed", "memory.expiring"] as const;

/** The page that lists notes. */
export const MEMORY_PAGE = "/memory";
export const memoryNoteHref = (id: string): string => `/memory?note=${encodeURIComponent(id)}`;
