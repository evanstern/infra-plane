// The unified change timeline on the wire (spec 043): GET /api/timeline and the list_timeline tool.
// Events are read models over existing sources; none is stored.
import { z } from "zod";
import { actorSchema } from "./actor.js";

/** A later slice appends to this list. */
export const TIMELINE_KINDS = [
  "plan.proposed",
  "plan.approved",
  "plan.rejected",
  "change.applied",
  "backup.run",
  "restore-proof.recorded",
  "agent-key.created",
  "agent-key.revoked",
  "alert.fired",
  "alert.resolved",
  "notification.sent",
  "schedule.run",
  "schedule.change",
  "runbook.run",
  "storage.remount",
  "cert.renewed",
  "report.written",
  "deploy.started",
  "deploy.succeeded",
  "deploy.failed",
  "network.synced",
  "network.sync-failed",
  "incident",
  "image.bump-opened",
  "fix-pr.opened",
  "vm.proposed",
  "iac.applied",
  "iac.apply-failed",
  "engine.unreachable",
  "engine.recovered",
  "engine.slow",
  "engine.slow-cleared",
  "device.found",
  "device.adopted",
  "device.ignored",
  "network.scanned",
] as const;
export const timelineKindSchema = z.enum(TIMELINE_KINDS);
export type TimelineKind = z.infer<typeof timelineKindSchema>;

export const TIMELINE_OUTCOMES = ["ok", "failed", "running", "unknown"] as const;
export const timelineOutcomeSchema = z.enum(TIMELINE_OUTCOMES);
export type TimelineOutcome = z.infer<typeof timelineOutcomeSchema>;

/**
 * `vm:<vmid>`, `node:<name>`, `service:<name>`, `stack:<host>/<stack>`, `workload:<host>/<id>` or
 * `share:<instance>/<share>` or `engine:<name>` (spec 085; spec 044: the host is a runtime host name, which has no `/`; spec 060:
 * the instance is a storage instance name, which has no `/`).
 */
export const ENTITY_KEY_RE =
  /^(vm:[1-9][0-9]*|node:.+|service:.+|stack:[^/]+\/.+|workload:[^/]+\/.+|share:[^/]+\/.+|engine:.+|device:.+)$/;
export const entityKeySchema = z.string().regex(ENTITY_KEY_RE);
export type EntityKey = z.infer<typeof entityKeySchema>;

export const TIMELINE_LIMIT_DEFAULT = 50;
export const TIMELINE_LIMIT_MAX = 200;
export const TIMELINE_SUMMARY_MAX = 160;
/** The most events a text search reads before it returns what it has (spec 099 D3). */
export const TIMELINE_SEARCH_SCAN_MAX = 2000;
export const TIMELINE_QUERY_MAX = 200;

const timelineEventBase = z.object({
  id: z.string(),
  at: z.string(),
  kind: timelineKindSchema,
  actor: actorSchema,
  via: z.literal("assistant").nullable(),
  summary: z.string().max(TIMELINE_SUMMARY_MAX),
  entity: entityKeySchema.nullable(),
  outcome: timelineOutcomeSchema.nullable(),
  link: z.string().nullable(),
  source: z.string(),
  /**
   * The plan's or operation's parameters as flat strings, redacted as audit args are, so a text
   * search can match them (spec 099 D2). The view does not render them.
   */
  params: z.record(z.string(), z.string()).optional(),
  /** The incident this event belongs to, when it is a member's or the incident's own (spec 066 D8). */
  incident: z.object({ id: z.string(), title: z.string(), link: z.string() }).optional(),
  /** The plan an audit event of a plan belongs to (spec 145); absent on every other event. */
  planId: z.string().optional(),
});

/**
 * One timeline event. With `group=plan` (spec 145) a plan's events come as one entry, placed at the
 * plan's newest matching event: `summary` says where the plan ended and `plan.events` holds every
 * recorded event of the plan, oldest first. The audit trail itself is unchanged.
 */
export const timelineEventSchema = timelineEventBase.extend({
  plan: z
    .object({
      id: z.string(),
      /** The plan's brief title, else the action in words. */
      title: z.string(),
      events: z.array(timelineEventBase),
    })
    .optional(),
});
export type TimelineEventView = z.infer<typeof timelineEventSchema>;
/** An event without a plan group: what `plan.events` holds. */
export type TimelinePlanEventView = z.infer<typeof timelineEventBase>;

/** The value of `group` that folds a plan's events into one entry (spec 145). */
export const TIMELINE_GROUP_PLAN = "plan";

/** GET /api/timeline. Query values are strings; the timeline service checks their values. */
export const timelineQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  entity: z.string().optional(),
  /** Repeatable, or comma-separated. */
  kind: z.union([z.string(), z.array(z.string())]).optional(),
  actor: z.string().optional(),
  /** Case-insensitive text search over summary, entity and parameters (spec 099 D3). */
  q: z.string().optional(),
  /** `plan`: one entry per plan, at its newest matching event (spec 145). Other values are refused. */
  group: z.string().optional(),
  limit: z.string().optional(),
  cursor: z.string().optional(),
});
export type TimelineQueryRequest = z.infer<typeof timelineQuerySchema>;

export const timelinePageSchema = z.object({
  events: z.array(timelineEventSchema),
  nextCursor: z.string().nullable(),
  /** Names of sources that could not be read for this page. */
  unreachable: z.array(z.string()),
  /**
   * With a text search: the time of the oldest event scanned, so the view can say how far back the
   * search looked (spec 099 D3). Absent without a search.
   */
  searchedTo: z.string().nullable().optional(),
});
export type TimelinePage = z.infer<typeof timelinePageSchema>;
