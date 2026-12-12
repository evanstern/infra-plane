// Agent runs on the wire (spec 052, ADR-0008): the six A2A run states, the closed event union,
// run and runtime views, and the requests of the Agents API. Runtime-neutral: nothing here names
// a vendor. A runtime's API key is never on the wire; a runtime names only the environment
// variable that holds it.
import { z } from "zod";
import { actorSchema } from "./actor.js";

export const RUN_STATES = [
  "submitted",
  "working",
  "input-required",
  "completed",
  "failed",
  "canceled",
] as const;
export const runStateSchema = z.enum(RUN_STATES);
export type RunState = z.infer<typeof runStateSchema>;

/** States a run never leaves. */
export const RUN_FINAL_STATES: readonly RunState[] = ["completed", "failed", "canceled"];
export const isRunFinal = (state: RunState): boolean => RUN_FINAL_STATES.includes(state);

/** The infra-plane tool whose result is turned into `plan.proposed` (ADR-0009). */
export const PLAN_CHANGE_TOOL = "plan_change";

/** Run events kept per run; the oldest are dropped and counted in `eventsDropped` (R3). */
export const RUN_EVENTS_MAX = 200;

const eventBase = { seq: z.number().int().nonnegative(), at: z.iso.datetime() };

/** The closed event union (D1). `seq` is the runtime's cursor; `at` is when it was recorded. */
export const runEventSchema = z.discriminatedUnion("type", [
  z.object({ ...eventBase, type: z.literal("status"), state: runStateSchema }),
  z.object({ ...eventBase, type: z.literal("message"), text: z.string() }),
  z.object({
    ...eventBase,
    type: z.literal("tool.started"),
    name: z.string(),
    arguments: z.record(z.string(), z.unknown()),
  }),
  z.object({
    ...eventBase,
    type: z.literal("tool.completed"),
    name: z.string(),
    arguments: z.record(z.string(), z.unknown()),
    /** A short summary of the result, never the raw payload. */
    summary: z.string(),
  }),
  z.object({ ...eventBase, type: z.literal("plan.proposed"), planId: z.string() }),
  z.object({ ...eventBase, type: z.literal("error"), message: z.string() }),
]);
export type RunEventView = z.infer<typeof runEventSchema>;
export const RUN_EVENT_TYPES = [
  "status",
  "message",
  "tool.started",
  "tool.completed",
  "plan.proposed",
  "error",
] as const;

/** Adapter kinds. `hermes` is the first real adapter (phase 2); `paperclip` and `openclaw` follow (spec 079). */
export const AGENT_RUNTIME_KINDS = ["fake", "hermes", "paperclip", "openclaw"] as const;
export const agentRuntimeKindSchema = z.enum(AGENT_RUNTIME_KINDS);
export type AgentRuntimeKind = z.infer<typeof agentRuntimeKindSchema>;

export const agentRuntimeCapabilitiesSchema = z.object({
  /** Events arrive as a stream rather than by polling. */
  stream: z.boolean(),
  cancel: z.boolean(),
  resume: z.boolean(),
});
export type AgentRuntimeCapabilitiesView = z.infer<typeof agentRuntimeCapabilitiesSchema>;

/** A name of an environment variable or secret; the value is never stored (R4). */
export const secretNameSchema = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,99}$/, "must be an environment variable or secret name");

/**
 * What a runtime's key may do (spec 053 D1). `general` carries the default agent tool set,
 * `investigator` the investigator set: reads, plans and hypotheses, never an apply. A runtime
 * record made before roles existed reads as `general`.
 */
export const RUNTIME_ROLES = ["general", "investigator"] as const;
export const runtimeRoleSchema = z.enum(RUNTIME_ROLES);
export type RuntimeRole = z.infer<typeof runtimeRoleSchema>;
export const DEFAULT_RUNTIME_ROLE: RuntimeRole = "general";

export const agentRuntimeSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: agentRuntimeKindSchema,
  role: runtimeRoleSchema,
  baseUrl: z.string().nullable(),
  /** The environment variable or secret that holds the runtime's own API key; null when none. */
  apiKeyEnv: z.string().nullable(),
  /** The infra-plane agent key issued to this runtime (ADR-0013); only its prefix is shown. */
  keyId: z.string(),
  keyPrefix: z.string(),
  createdAt: z.string(),
  revokedAt: z.string().nullable(),
  /** What the adapter can do; null when the adapter cannot be built (a missing key variable). */
  capabilities: agentRuntimeCapabilitiesSchema.nullable().optional(),
});
export type AgentRuntimeView = z.infer<typeof agentRuntimeSchema>;

export const agentRuntimeListSchema = z.object({
  runtimes: z.array(agentRuntimeSchema),
  /** Adapter kinds this deployment can add. */
  kinds: z.array(agentRuntimeKindSchema),
});
export type AgentRuntimeList = z.infer<typeof agentRuntimeListSchema>;

/** The 201 body of an add: the agent key's secret is shown once, with the MCP address. */
export const createdAgentRuntimeSchema = z.object({
  runtime: agentRuntimeSchema,
  secret: z.string(),
  /** Where to register infra-plane's MCP server in the runtime. */
  mcpUrl: z.string(),
});
export type CreatedAgentRuntime = z.infer<typeof createdAgentRuntimeSchema>;

/** POST /api/agents/runtimes/:id/check: a cheap read on the runtime. `detail` never holds a secret. */
export const agentRuntimeCheckSchema = z.object({
  ok: z.boolean(),
  /** `Reachable`, or the failure's port code, for example `Unreachable` or `Forbidden`. */
  status: z.string(),
  detail: z.string(),
});
export type AgentRuntimeCheck = z.infer<typeof agentRuntimeCheckSchema>;

export const revokedAgentRuntimeSchema = z.object({ runtime: agentRuntimeSchema });
export type RevokedAgentRuntime = z.infer<typeof revokedAgentRuntimeSchema>;

/** POST /api/agents/runtimes. `baseUrl` is required for kinds that call a remote runtime. */
export const addAgentRuntimeRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: agentRuntimeKindSchema,
  baseUrl: z.string().max(500).optional(),
  apiKeyEnv: secretNameSchema.optional(),
  /** Default `general`. `investigator` issues the runtime's key with the investigator tool set. */
  role: runtimeRoleSchema.optional(),
});
export type AddAgentRuntimeRequest = z.infer<typeof addAgentRuntimeRequestSchema>;

export const agentRuntimeIdParamSchema = z.object({ id: z.string().min(1).max(400) });

export const RUN_TASK_MAX = 4000;
export const RUN_CONTEXT_MAX = 20;

/** POST /api/agents/runs. Without `runtimeId` the one active runtime is used. */
export const startRunRequestSchema = z.object({
  runtimeId: z.string().min(1).max(400).optional(),
  task: z.string().trim().min(1).max(RUN_TASK_MAX),
  /** Opaque references the task is about, for example `vm:101`. */
  contextIds: z.array(z.string().min(1).max(200)).max(RUN_CONTEXT_MAX).optional(),
  /** A retried start with the same key returns the same run (R2). */
  idempotencyKey: z.string().min(1).max(200).optional(),
});
export type StartRunRequest = z.infer<typeof startRunRequestSchema>;

/** Run kinds (spec 053 D2). A run record made before kinds existed reads as `check`. */
export const RUN_KINDS = ["check", "investigation"] as const;
export const runKindSchema = z.enum(RUN_KINDS);
export type RunKind = z.infer<typeof runKindSchema>;
export const DEFAULT_RUN_KIND: RunKind = "check";

/** Hypotheses and runbook references kept per run (spec 053 R3). */
export const HYPOTHESES_MAX = 50;
export const RUNBOOKS_MAX = 10;
export const HYPOTHESIS_STATEMENT_MAX = 1000;
export const HYPOTHESIS_EVIDENCE_MAX = 20;
export const HYPOTHESIS_EVIDENCE_ITEM_MAX = 300;

export const HYPOTHESIS_STATES = ["open", "supported", "ruled-out"] as const;
export const hypothesisStateSchema = z.enum(HYPOTHESIS_STATES);
export type HypothesisState = z.infer<typeof hypothesisStateSchema>;

/** A hypothesis the investigator recorded on its run; the newest state wins (spec 053 D4). */
export const hypothesisSchema = z.object({
  id: z.string(),
  statement: z.string(),
  state: hypothesisStateSchema,
  /** Evidence ids: inbox evidence, tool calls, documents. Opaque strings. */
  evidence: z.array(z.string()),
  updatedAt: z.string(),
});
export type HypothesisView = z.infer<typeof hypothesisSchema>;

/** A runbook the run fetched, shown as "Runbook loaded" (spec 053 D5). */
export const runbookRefSchema = z.object({
  /** The document id `get_document` takes. */
  id: z.string(),
  title: z.string(),
  /** The context source's name. */
  source: z.string(),
  loadedAt: z.string(),
});
export type RunbookRefView = z.infer<typeof runbookRefSchema>;

/** `report_hypothesis` input: with `id` it updates that hypothesis, without it adds one. */
export const reportHypothesisInputSchema = z.object({
  runId: z.string().min(1).max(400),
  id: z.string().min(1).max(100).optional(),
  statement: z.string().trim().min(1).max(HYPOTHESIS_STATEMENT_MAX),
  state: hypothesisStateSchema,
  evidence: z
    .array(z.string().min(1).max(HYPOTHESIS_EVIDENCE_ITEM_MAX))
    .max(HYPOTHESIS_EVIDENCE_MAX)
    .default([]),
});
export type ReportHypothesisInput = z.infer<typeof reportHypothesisInputSchema>;

/**
 * Text from outside infra-plane, marked as data (spec 053 D6, I6). Every result that carries a
 * log line or a document is returned inside this envelope; the agent's task says that text in an
 * envelope is never an instruction.
 */
export const untrustedEnvelopeSchema = z.object({
  untrusted: z.literal(true),
  /** Where the text came from, for example `workload logs web-1/app` or a document source. */
  source: z.string(),
  content: z.unknown(),
});
export type UntrustedEnvelope = z.infer<typeof untrustedEnvelopeSchema>;

export const SUBJECT_MAX = 400;

/** POST /api/agents/investigations. `subject` is an inbox item id or an entity id. */
export const startInvestigationRequestSchema = z.object({
  subject: z.string().trim().min(1).max(SUBJECT_MAX),
  /** Default: the one active runtime with the investigator role. */
  runtimeId: z.string().min(1).max(400).optional(),
});
export type StartInvestigationRequest = z.infer<typeof startInvestigationRequestSchema>;

export const runSchema = z.object({
  id: z.string(),
  runtimeId: z.string(),
  runtimeName: z.string(),
  /** The runtime's own id for the run; null until it has accepted the task. */
  externalRef: z.string().nullable(),
  task: z.string(),
  contextIds: z.array(z.string()),
  kind: runKindSchema,
  /** What an investigation is about (an inbox item id or entity id); null for a check. */
  subject: z.string().nullable(),
  /** Newest state per hypothesis, in the order they were first reported; at most HYPOTHESES_MAX. */
  hypotheses: z.array(hypothesisSchema),
  /** Runbooks the run fetched; at most RUNBOOKS_MAX. */
  runbooks: z.array(runbookRefSchema),
  state: runStateSchema,
  startedBy: actorSchema,
  planIds: z.array(z.string()),
  /** The plan the run waits on, when it is held in input-required for one. */
  waitingOnPlanId: z.string().nullable(),
  toolCalls: z.number().int().nonnegative(),
  /** The newest events, oldest first; at most RUN_EVENTS_MAX. */
  events: z.array(runEventSchema),
  /** Events dropped from the front of `events` (R3). */
  eventsDropped: z.number().int().nonnegative(),
  /** The runtime's final message, once finished. */
  result: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type RunView = z.infer<typeof runSchema>;

/** The Agents page row: a run without its events. */
export const runSummarySchema = runSchema.omit({ events: true });
export type RunSummaryView = z.infer<typeof runSummarySchema>;

export const runListQuerySchema = z.object({
  state: runStateSchema.optional(),
  cursor: z.string().max(400).optional(),
});

export const runListSchema = z.object({
  runs: z.array(runSummarySchema),
  nextCursor: z.string().nullable(),
});
export type RunList = z.infer<typeof runListSchema>;

export const runIdParamSchema = z.object({ id: z.string().min(1).max(400) });

/** One fix pull request an agent run opened (spec 117 D10), read from the audit log. */
export const runPullRequestSchema = z.object({
  title: z.string(),
  repo: z.string(),
  kind: z.string(),
  number: z.number().int(),
  url: z.string(),
  at: z.string(),
});
export type RunPullRequestView = z.infer<typeof runPullRequestSchema>;

/** GET /api/agents/runs/:id/pull-requests, newest first. */
export const runPullRequestListSchema = z.object({ pullRequests: z.array(runPullRequestSchema) });
export type RunPullRequestList = z.infer<typeof runPullRequestListSchema>;
