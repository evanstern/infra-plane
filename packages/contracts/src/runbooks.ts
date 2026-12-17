// Executable runbooks on the wire (spec 118, ADR-0074): the parsed runbook, its runnable cells,
// and a run with one recorded step per cell. A runbook is a Markdown document the context sources
// hold; a run is a record infra-plane owns (ADR-0011) and is started by an operator only.
import { z } from "zod";
import { actorSchema } from "./actor.js";

/** The fence info-string word of a runnable cell, and of the params block (D1, D3). */
export const RUNBOOK_CELL_LANG = "infra-plane";
export const RUNBOOK_PARAMS_LANG = "infra-plane-params";
/** The fence word of a host command cell (spec 119 D1, ADR-0075). */
export const RUNBOOK_COMMAND_LANG = "infra-plane-sh";

/** Characters of a step's raw result a run keeps; the rest is cut and the step says so (D5). */
export const RUNBOOK_RAW_MAX = 50_000;
export const RUNBOOK_CELLS_MAX = 100;
export const RUNBOOK_PARAM_VALUE_MAX = 500;
export const RUNBOOK_SKIP_REASON_MAX = 500;
export const RUNBOOK_RUNS_LIMIT_DEFAULT = 20;
export const RUNBOOK_RUNS_LIMIT_MAX = 100;

export const RUNBOOK_STEP_STATES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
  "waiting-plan",
] as const;
export const runbookStepStateSchema = z.enum(RUNBOOK_STEP_STATES);
export type RunbookStepState = z.infer<typeof runbookStepStateSchema>;

export const RUNBOOK_RUN_STATES = ["open", "finished"] as const;
export const runbookRunStateSchema = z.enum(RUNBOOK_RUN_STATES);
export type RunbookRunState = z.infer<typeof runbookRunStateSchema>;

/** A runbook id is the document id: `<source>:<item id>`. */
export const runbookIdSchema = z.string().min(1).max(500);
export const runbookRunIdSchema = z
  .string()
  .regex(/^urn:infra-plane:runbook-run:[0-9a-f-]{36}$/, "must be a runbook run id");

export const runbookParamSchema = z.object({
  name: z.string(),
  description: z.string(),
  default: z.string().nullable(),
});
export type RunbookParamView = z.infer<typeof runbookParamSchema>;

/** One `infra-plane` block, in document order. A cell that cannot run says why. */
export const runbookCellSchema = z.object({
  /** 0-based position among the document's cells. */
  index: z.number().int().nonnegative(),
  /** A tool cell runs an infra-plane tool; a command cell runs a shell command on a host (spec 119). */
  kind: z.enum(["tool", "command"]).default("tool"),
  title: z.string().nullable(),
  tool: z.string().nullable(),
  /** A command cell's host, as written (an entity key or `{{name}}`); null for a tool cell. */
  host: z.string().nullable().default(null),
  timeoutSec: z.number().int().nullable().default(null),
  /** The cell's input as written, `{{name}}` placeholders intact; null when invalid. */
  input: z.record(z.string(), z.unknown()).nullable(),
  valid: z.boolean(),
  /** Why the cell cannot run; null when it can. */
  reason: z.string().nullable(),
  /** What the tool does to infra-plane or the estate; null for an unknown tool. */
  effect: z.enum(["read", "ui", "record", "change"]).nullable(),
  /** 1-based line of the opening fence. */
  line: z.number().int().positive(),
});
export type RunbookCellView = z.infer<typeof runbookCellSchema>;

export const runbookSegmentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("prose"), text: z.string() }),
  z.object({ kind: z.literal("cell"), cell: runbookCellSchema }),
]);
export type RunbookSegment = z.infer<typeof runbookSegmentSchema>;

export const runbookLastRunSchema = z.object({
  id: z.string(),
  state: runbookRunStateSchema,
  startedAt: z.string(),
});

export const runbookSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.string(),
  locator: z.string(),
  runnableSteps: z.number().int().nonnegative(),
  invalidSteps: z.number().int().nonnegative(),
  lastRun: runbookLastRunSchema.nullable(),
});
export type RunbookSummary = z.infer<typeof runbookSummarySchema>;

export const runbookListSchema = z.object({
  runbooks: z.array(runbookSummarySchema),
  /** Document sources that failed and were skipped. */
  skipped: z.array(z.string()),
});
export type RunbookListView = z.infer<typeof runbookListSchema>;

export const runbookViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.string(),
  locator: z.string(),
  url: z.string().nullable(),
  version: z.string(),
  updatedAt: z.string(),
  params: z.array(runbookParamSchema),
  /** Why the params block could not be read; null when it is absent or fine. */
  paramsError: z.string().nullable(),
  segments: z.array(runbookSegmentSchema),
  runnableSteps: z.number().int().nonnegative(),
  invalidSteps: z.number().int().nonnegative(),
  truncated: z.boolean(),
  /** Whether host commands are switched on (IP_RUNBOOK_COMMANDS); command cells cannot run when off. */
  hostCommands: z.enum(["on", "off"]).default("off"),
});
export type RunbookView = z.infer<typeof runbookViewSchema>;

/** A command step as it would run: where, as whom, the exact text and its hash (spec 119 D6, ADR-0131). */
export const runbookCommandPreviewSchema = z.object({
  host: z.string(),
  account: z.string().nullable(),
  timeoutSec: z.number().int(),
  text: z.string(),
  /** SHA-256 of the exact text; a run approval echoes it back (ADR-0131 decision 2). */
  commandSha256: z.string().nullable().default(null),
});
export type RunbookCommandPreview = z.infer<typeof runbookCommandPreviewSchema>;

/** What a confirmation would show for a step that writes (D2); never stored. */
export const runbookStepPreviewSchema = z.object({
  operation: z.string(),
  summary: z.string(),
  effect: z.enum(["record", "change"]),
  records: z.array(z.object({ kind: z.string(), id: z.string(), label: z.string() })),
  reasonRequired: z.boolean(),
  /** A command step's preview: where it would run, as whom, and the exact text (spec 119 D6). */
  command: runbookCommandPreviewSchema.nullable().default(null),
});
export type RunbookStepPreview = z.infer<typeof runbookStepPreviewSchema>;

export const runbookStepSchema = z.object({
  index: z.number().int().nonnegative(),
  kind: z.enum(["tool", "command"]).default("tool"),
  title: z.string().nullable(),
  tool: z.string().nullable(),
  effect: z.enum(["read", "ui", "record", "change"]).nullable(),
  state: runbookStepStateSchema,
  /** The resolved input the step ran with; null for an invalid cell. */
  input: z.record(z.string(), z.unknown()).nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  summary: z.string().nullable(),
  /** The operation's own result as text, cut at RUNBOOK_RAW_MAX. */
  raw: z.string().nullable(),
  rawTruncated: z.boolean(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  auditEntryId: z.string().nullable(),
  planId: z.string().nullable(),
  /** The plan's own status once seen (`pending`, `approved`, `applied`, ...); null before a plan. */
  planState: z.string().nullable(),
  skipReason: z.string().nullable(),
  /** True when the cell could not run from the start. */
  invalid: z.boolean(),
  /** A command step (spec 119 D7): the host, the account it ran as, the exit code and the output. */
  host: z.string().nullable().default(null),
  account: z.string().nullable().default(null),
  exitCode: z.number().int().nullable().default(null),
  durationMs: z.number().int().nullable().default(null),
  stdout: z.string().nullable().default(null),
  stderr: z.string().nullable().default(null),
  /** True when either output stream was cut at 50,000 characters. */
  outputTruncated: z.boolean().default(false),
  /** Why a command step cannot run now (host commands off, no runbook account); null when it can. */
  blocked: z.string().nullable().default(null),
  /** When the run's one approval covered this step's plan (ADR-0131); null for an ordinary approval. */
  approvedWithRun: z.string().nullable().default(null),
  /** A command step still to run, as it would run, so the start can show every command (ADR-0131 decision 1). */
  command: runbookCommandPreviewSchema.nullable().default(null),
});
export type RunbookStepView = z.infer<typeof runbookStepSchema>;

/** Where a run approval stands (ADR-0131 decision 7): live, lapsed with its run or window, or ended by a failure. */
export const RUNBOOK_RUN_APPROVAL_STATES = ["live", "lapsed", "ended"] as const;
export const runbookRunApprovalStateSchema = z.enum(RUNBOOK_RUN_APPROVAL_STATES);
export type RunbookRunApprovalState = z.infer<typeof runbookRunApprovalStateSchema>;

/** The one approval of a run's commands (ADR-0131 decision 2): who, when, and what it covers. */
export const runbookRunApprovalSchema = z.object({
  id: z.string(),
  by: z.object({ subject: z.string(), issuer: z.string(), displayName: z.string() }),
  at: z.string(),
  /** After this the approval covers nothing (the plan expiry window from `at`). */
  expiresAt: z.string(),
  /** Each covered command cell and its fingerprint: a hash of the resolved text, host and account. */
  covers: z.array(z.object({ step: z.number().int().nonnegative(), fingerprint: z.string() })),
  state: runbookRunApprovalStateSchema,
  /** Why it ended; set when `state` is `ended`. */
  endedReason: z.string().nullable().default(null),
});
export type RunbookRunApprovalView = z.infer<typeof runbookRunApprovalSchema>;

export const runbookRunSchema = z.object({
  id: z.string(),
  runbookId: z.string(),
  runbookTitle: z.string(),
  source: z.string(),
  /** The document version the run is pinned to (D6). */
  version: z.string(),
  params: z.record(z.string(), z.string()),
  startedBy: actorSchema,
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  state: runbookRunStateSchema,
  steps: z.array(runbookStepSchema),
  /** True when the document's current version differs from the pinned one (D6). */
  documentChanged: z.boolean(),
  /** The document's current version, when it could be read. */
  currentVersion: z.string().nullable(),
  /** The step the operator may run next; null when the run is finished or blocked. */
  nextStep: z.number().int().nonnegative().nullable(),
  /** The run's one approval of its commands, or null when none was given (ADR-0131). */
  approval: runbookRunApprovalSchema.nullable().default(null),
});
export type RunbookRunView = z.infer<typeof runbookRunSchema>;

export const runbookRunsSchema = z.object({ runs: z.array(runbookRunSchema) });
export type RunbookRunsView = z.infer<typeof runbookRunsSchema>;

/** What running a step returns: the run after the step, and the preview when it awaits a confirm. */
export const runbookStepResultSchema = z.object({
  run: runbookRunSchema,
  /** Set when the step writes and has not been confirmed; nothing ran. */
  preview: runbookStepPreviewSchema.nullable(),
});
export type RunbookStepResult = z.infer<typeof runbookStepResultSchema>;

// Requests -----------------------------------------------------------------------------------------

export const runbookStartRequestSchema = z.object({
  runbookId: runbookIdSchema,
  params: z.record(z.string(), z.string().max(RUNBOOK_PARAM_VALUE_MAX)).optional(),
});
export type RunbookStartRequest = z.infer<typeof runbookStartRequestSchema>;

export const runbookStepRequestSchema = z.object({
  /** Step to run; absent: the next one. */
  step: z.number().int().nonnegative().optional(),
  /** `true` runs consecutive read steps up to the next write (D4). */
  toNextWrite: z.boolean().optional(),
  /** `true` confirms the preview of a write step; without it a write only previews. */
  confirm: z.boolean().optional(),
  reason: z.string().min(1).max(500).optional(),
  /**
   * `true` is the operator's press to run the commands the run approval covers (ADR-0131
   * decision 4); without it a covered step previews like any write.
   */
  useRunApproval: z.boolean().optional(),
});
export type RunbookStepRequest = z.infer<typeof runbookStepRequestSchema>;

/** One command cell as the operator was shown it; the approval echoes it back (ADR-0131 decision 2). */
export const runbookCommandFingerprintSchema = z.object({
  step: z.number().int().nonnegative(),
  commandSha256: z.string().regex(/^[0-9a-f]{64}$/, "must be a SHA-256 hex digest"),
  host: z.string().min(1).max(500),
  account: z.string().min(1).max(500),
});
export type RunbookCommandFingerprint = z.infer<typeof runbookCommandFingerprintSchema>;

/** POST /api/runbooks/runs/:runId/approval: every command cell still to run, as it was shown. */
export const runbookRunApproveRequestSchema = z.object({
  fingerprints: z.array(runbookCommandFingerprintSchema).min(1).max(RUNBOOK_CELLS_MAX),
});
export type RunbookRunApproveRequest = z.infer<typeof runbookRunApproveRequestSchema>;

export const runbookSkipRequestSchema = z.object({
  step: z.number().int().nonnegative(),
  reason: z.string().trim().min(1).max(RUNBOOK_SKIP_REASON_MAX),
});
export type RunbookSkipRequest = z.infer<typeof runbookSkipRequestSchema>;

export const runbookRunsQuerySchema = z.object({
  runbookId: runbookIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(RUNBOOK_RUNS_LIMIT_MAX).optional(),
});
