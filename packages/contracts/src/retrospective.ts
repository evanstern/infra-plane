// The weekly retrospective on the wire (spec 177): a run and its proposals, as the operator's
// review page reads them. A proposal holds what a model worded from code-built facts and the audit
// rows it rests on; nothing here accepts on its own.
import { z } from "zod";

export const retroEvidenceSchema = z.object({ seq: z.number().int(), hash: z.string() });

export const retroProposalSchema = z.object({
  id: z.string(),
  key: z.string(),
  minerId: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  wording: z.enum(["model", "template"]),
  tainted: z.boolean(),
  taintReasons: z.array(z.string()),
  /** A memory note the guard held back (spec 185): Dismiss, the note's Drop, is the only choice. */
  blocked: z.boolean().optional(),
  evidence: z.array(retroEvidenceSchema),
  facts: z.record(
    z.string(),
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.array(z.union([z.string(), z.number(), z.boolean()])),
    ]),
  ),
  /** What accepting does; the page names it by `kind` only. */
  action: z
    .object({
      kind: z.enum([
        "research-item",
        "eval-case-draft",
        "lesson-draft",
        "runbook-draft",
        "policy-hint",
        "memory-note",
      ]),
    })
    .passthrough(),
  state: z.enum(["open", "accepted", "dismissed"]),
  decidedAt: z.string().nullable(),
  decidedBy: z.string().nullable(),
  evidenceAtDecision: z.number().nullable(),
  resultId: z.string().nullable(),
});
export type RetroProposalView = z.infer<typeof retroProposalSchema>;

export const retroRunSchema = z.object({
  id: z.string(),
  trigger: z.enum(["schedule", "manual"]),
  miners: z.array(z.string()),
  state: z.enum(["complete", "stopped"]),
  reason: z.string().nullable(),
  windowFrom: z.string(),
  windowTo: z.string(),
  rowsRead: z.number().int(),
  found: z.number().int(),
  deduped: z.number().int(),
  capped: z.number().int(),
  /** Findings dropped before filing, by reason (spec 182), for example `lessons: capture-off`. */
  skipped: z.record(z.string(), z.number().int()).optional(),
  proposals: z.array(retroProposalSchema),
});
export type RetroRunView = z.infer<typeof retroRunSchema>;

/** GET /api/retrospective. */
export const retroListSchema = z.object({
  enabled: z.boolean(),
  runs: z.array(retroRunSchema),
});
export type RetroListView = z.infer<typeof retroListSchema>;

/** POST /api/retrospective/run: `run` is present when a run happened. */
export const retroRunNowSchema = z.object({
  state: z.enum(["disabled", "busy", "complete", "stopped"]),
  run: retroRunSchema.optional(),
});
export type RetroRunNowView = z.infer<typeof retroRunNowSchema>;

/** The answer of an accept or a dismiss. */
export const retroDecisionSchema = z.object({
  run: retroRunSchema,
  proposal: retroProposalSchema,
  /** A memory-note proposal only: Undo of the note's accept or drop, until `until` (spec 185 D3). */
  undo: z.object({ token: z.string().min(1), until: z.string().min(1) }).optional(),
});
export type RetroDecisionView = z.infer<typeof retroDecisionSchema>;
