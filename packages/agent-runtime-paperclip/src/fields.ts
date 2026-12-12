// Every Paperclip wire name this adapter reads or sends, in one place (spec 079 D2, ADR-0072).
//
// SOURCES (public docs, read 2026-12-12; nothing was run against a real Paperclip):
//   https://raw.githubusercontent.com/paperclipai/paperclip/HEAD/docs/api/overview.md
//     base path /api, `Authorization: Bearer <token>`, JSON bodies, errors as { "error": "..." },
//     codes 400/401/403/404/409/422 (422 = invalid state transition), successful responses return
//     the entity directly.
//   .../docs/api/issues.md
//     GET  /api/companies/{companyId}/issues   (filters: status, assigneeAgentId, projectId, kvLabel)
//     POST /api/companies/{companyId}/issues   (title, description, status, assigneeAgentId,
//                                               projectId, kvLabels)
//     GET  /api/issues/{issueId}
//     PATCH /api/issues/{issueId}              ({ status, comment } - "comment" adds a comment in the
//                                               same call)
//     GET  /api/issues/{issueId}/comments, POST /api/issues/{issueId}/comments ({ body })
//     Issue lifecycle: backlog -> todo -> in_progress -> in_review -> done; blocked; terminal
//     states done and cancelled; started_at and completed_at are set by the server.
//     kvLabels: Record<string,string>, at most 64 keys, `paperclip.*` reserved; list filter
//     `kvLabel=key=value`.
//   .../docs/api/companies.md   GET /api/companies/{companyId} (used as the cheap Check read)
//   .../docs/api/authentication.md   agent API keys are long-lived bearer tokens
//
// ASSUMED (not stated in those pages; a live run, with the operator's go-ahead, confirms them):
//   - the camelCase names of timestamps on an issue (createdAt, startedAt, completedAt,
//     cancelledAt, updatedAt) and of a comment (id, body, createdAt, authorAgentId, authorUserId);
//   - that a list response is a bare array (or an object holding one under issues / comments);
//   - that moving a blocked or in_review issue back to in_progress by PATCH is allowed for the
//     key's principal, and that a non-agent token may create issues assigned to an agent;
//   - the issue URL path shown on the run page, `<base>/issues/<id>`.
// Each field below is a list of candidate names tried in order; a payload with none of them
// yields an empty value, never an error.
import type { AgentRunState } from "@infra-plane/core";

/** Documented: issue status -> port state (spec 079 D2). An unlisted status is treated as working. */
export const STATUS_STATE: Readonly<Record<string, AgentRunState>> = {
  backlog: "submitted",
  todo: "submitted",
  in_progress: "working",
  // A person has to look: review and blocked both wait on input.
  in_review: "input-required",
  blocked: "input-required",
  done: "completed",
  cancelled: "canceled",
  canceled: "canceled",
};

/** Statuses written by this adapter (documented values). */
export const STATUS_WRITE = { create: "todo", cancel: "cancelled", resume: "in_progress" } as const;

export const FIELD = {
  id: ["id"],
  status: ["status"],
  title: ["title"],
  createdAt: ["createdAt", "created_at"],
  updatedAt: ["updatedAt", "updated_at"],
  startedAt: ["startedAt", "started_at"],
  completedAt: ["completedAt", "completed_at"],
  cancelledAt: ["cancelledAt", "cancelled_at", "canceledAt"],
  commentBody: ["body", "content", "text"],
  commentCreatedAt: ["createdAt", "created_at"],
  /** Set on a comment an agent wrote. */
  commentAgent: ["authorAgentId", "agentId", "author_agent_id"],
  /** Set on a comment a person (or a board key) wrote. */
  commentUser: ["authorUserId", "userId", "author_user_id"],
  /** Keys under which an object response may hold its list. */
  listWrappers: ["issues", "comments", "items", "data"],
} as const;

/** The key-value label that carries the idempotency key (the `paperclip.*` namespace is reserved). */
export const KEY_LABEL = "infraplane.key";

/** Fenced block that carries the context ids in an issue's description. */
export const CONTEXT_FENCE = "infra-plane-context";

/**
 * A plan id is an infra-plane URN (ADR-0020). Paperclip has no tool events, so an agent that
 * proposed a plan is read by the URN it names in a comment (assumed: the task asks it to).
 */
export const PLAN_ID = /urn:infra-plane:plan:[A-Za-z0-9._~-]+/;

/** Where an issue is shown in Paperclip's UI, relative to its base URL. Assumed. */
export const ISSUE_URL_PATH = "/issues/";

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const pick = (o: Record<string, unknown>, keys: readonly string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

export const pickString = (o: Record<string, unknown>, keys: readonly string[]): string | null => {
  const v = pick(o, keys);
  if (typeof v === "string" && v !== "") return v;
  if (typeof v === "number") return String(v);
  return null;
};

/** A list response: a bare array, or an object holding the array under a known wrapper name. */
export const listOf = (v: unknown): Record<string, unknown>[] => {
  const arr = Array.isArray(v)
    ? v
    : isRecord(v)
      ? (FIELD.listWrappers.map((k) => v[k]).find((x) => Array.isArray(x)) as unknown[] | undefined)
      : undefined;
  return (arr ?? []).filter(isRecord);
};

export const asDate = (v: unknown): Date | null => {
  if (typeof v === "string" && v !== "") {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    const d = new Date(v < 1e12 ? v * 1000 : v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
};
