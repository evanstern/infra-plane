// The one public error-code registry (ADR-0021, spec 025): stable kebab-case codes, each with an
// HTTP status, a retryable flag and a fixed default message. Messages carry no site data (ADR-0002).
import { z } from "zod";

export const ERROR_CODES = {
  unauthenticated: { status: 401, retryable: false, message: "Sign-in is required." },
  "csrf-failed": { status: 403, retryable: false, message: "The request failed the CSRF check." },
  "not-operator": { status: 403, retryable: false, message: "Only an operator may do this." },
  forbidden: { status: 403, retryable: false, message: "This is not allowed." },
  "not-found": { status: 404, retryable: false, message: "Not found." },
  "bad-input": { status: 400, retryable: false, message: "The request is not valid." },
  "timeline.invalid_filter": {
    status: 400,
    retryable: false,
    message: "A timeline filter is not valid.",
  },
  "timeline.invalid_cursor": {
    status: 400,
    retryable: false,
    message: "The timeline cursor is not valid.",
  },
  // A per-key cap was reached; the message names when the next call is allowed (spec 117 D7).
  "rate-limited": { status: 429, retryable: true, message: "Too many requests; try again later." },
  unsupported: { status: 422, retryable: false, message: "This is not supported." },
  "precheck-failed": { status: 422, retryable: false, message: "A precondition failed." },
  "not-pending": { status: 409, retryable: false, message: "The plan is not pending." },
  "stale-version": {
    status: 409,
    retryable: false,
    message: "The record changed; reload and try again.",
  },
  "not-approved": { status: 409, retryable: false, message: "The plan is not approved." },
  rejected: { status: 409, retryable: false, message: "The plan was rejected." },
  expired: { status: 409, retryable: false, message: "The plan has expired." },
  invalid: { status: 409, retryable: false, message: "The plan is no longer valid." },
  "already-claimed": {
    status: 409,
    retryable: false,
    message: "The plan is already being applied.",
  },
  "already-applied": { status: 409, retryable: false, message: "The plan was already applied." },
  drift: { status: 409, retryable: false, message: "The target changed since the plan was made." },
  "turn-limit": {
    status: 409,
    retryable: false,
    message: "The conversation has reached its turn limit.",
  },
  "turn-running": {
    status: 409,
    retryable: true,
    message: "A turn is still running in this conversation.",
  },
  "sign-in-failed": { status: 502, retryable: false, message: "Sign-in failed." },
  unreachable: { status: 503, retryable: true, message: "A dependency could not be reached." },
  "store-unavailable": {
    status: 503,
    retryable: true,
    message: "The record store is unavailable.",
  },
  "model-unavailable": { status: 503, retryable: true, message: "The model is unavailable." },
  internal: { status: 500, retryable: false, message: "Something went wrong." },
  // Workload runtime (spec 044).
  "runtime.host_not_found": {
    status: 404,
    retryable: false,
    message: "That runtime host is not configured.",
  },
  "runtime.workload_not_found": {
    status: 404,
    retryable: false,
    message: "That workload was not found on the host.",
  },
  "runtime.unsupported": {
    status: 409,
    retryable: false,
    message: "This runtime does not support that.",
  },
  "runtime.unreachable": {
    status: 502,
    retryable: true,
    message: "The runtime host could not be reached.",
  },
  // Unified health (spec 045).
  "health.bad_entity": {
    status: 400,
    retryable: false,
    message: "That is not a valid entity key.",
  },
  // Alerts and detectors (spec 059).
  "alerts.bad_token": {
    status: 401,
    retryable: false,
    message: "The sender token is missing or wrong.",
  },
  "alerts.bad_payload": {
    status: 400,
    retryable: false,
    message: "The alert payload is not valid.",
  },
  "alerts.unknown_sender": {
    status: 404,
    retryable: false,
    message: "That sender is not configured.",
  },
  "alerts.too_large": { status: 413, retryable: false, message: "The request body is too large." },
  "alerts.rate_limited": { status: 429, retryable: true, message: "Too many requests; slow down." },
  "alerts.unknown_group": {
    status: 404,
    retryable: false,
    message: "That alert group was not found.",
  },
  "alerts.unknown_notifier": {
    status: 404,
    retryable: false,
    message: "That notifier is not configured.",
  },
  "alerts.unknown_detector": {
    status: 404,
    retryable: false,
    message: "That learned detector is not configured.",
  },
  // Service catalog (spec 046).
  "catalog.conflict": {
    status: 409,
    retryable: false,
    message: "The service entry changed; reload and try again.",
  },
  "catalog.not_found": {
    status: 404,
    retryable: false,
    message: "That service is not in the catalog.",
  },
  "catalog.read_only": {
    status: 409,
    retryable: false,
    message: "The service catalog cannot be written.",
  },
  "catalog.invalid": {
    status: 400,
    retryable: false,
    message: "That service entry is not valid.",
  },
  // Household status page (spec 133).
  "household.note_invalid": {
    status: 400,
    retryable: false,
    message: "That status note is not valid.",
  },
  // Host access settings (spec 064).
  "host_access.conflict": {
    status: 409,
    retryable: false,
    message: "The host access settings changed; reload and try again.",
  },
  "host_access.not_found": {
    status: 404,
    retryable: false,
    message: "That host is not set up for access.",
  },
  "host_access.read_only": {
    status: 409,
    retryable: false,
    message: "Host access cannot be changed in this mode.",
  },
  "host_access.invalid": {
    status: 400,
    retryable: false,
    message: "Those host access settings are not valid.",
  },
  // Model providers and roles (spec 122).
  "models.conflict": {
    status: 409,
    retryable: false,
    message: "The model settings changed; reload and try again.",
  },
  "models.not_found": {
    status: 404,
    retryable: false,
    message: "That provider is not set up.",
  },
  "models.invalid": {
    status: 400,
    retryable: false,
    message: "Those model settings are not valid.",
  },
  "models.not_local": {
    status: 409,
    retryable: false,
    message: "Local-only mode is on, and that provider is not on a private address.",
  },
  "models.in_use": {
    status: 409,
    retryable: false,
    message: "A role still uses that provider.",
  },
  "models.unavailable": {
    status: 409,
    retryable: false,
    message: "No model is configured for that role.",
  },
  // Eval cases from conversations, and the model matrix (spec 176).
  "evals.draft_not_found": {
    status: 404,
    retryable: false,
    message: "That draft eval case does not exist.",
  },
  "evals.draft_conflict": {
    status: 409,
    retryable: false,
    message: "The draft changed; reload and try again.",
  },
  "evals.draft_invalid": {
    status: 400,
    retryable: false,
    message: "The draft eval case is not valid.",
  },
  "evals.source_invalid": {
    status: 422,
    retryable: false,
    message: "An eval case cannot be made from that.",
  },
  "evals.set_not_writable": {
    status: 409,
    retryable: false,
    message: "That set's file cannot be written; download the draft instead.",
  },
  "evals.matrix_invalid": {
    status: 400,
    retryable: false,
    message: "That model comparison is not valid.",
  },
  // Memory notes (spec 179).
  "memory.conflict": {
    status: 409,
    retryable: false,
    message: "The note changed; reload and try again.",
  },
  "memory.not_pending": {
    status: 409,
    retryable: false,
    message: "That note is not waiting for a decision.",
  },
  "memory.needs_review": {
    status: 409,
    retryable: false,
    message: "This note needs your review: open it and read the full note first.",
  },
  "memory.blocked": {
    status: 409,
    retryable: false,
    message: "The guard held this note back; it can only be dropped.",
  },
  "memory.undo_expired": {
    status: 409,
    retryable: false,
    message: "Undo is no longer offered for this change.",
  },
  // Retrospective proposals (spec 177).
  "retro.conflict": {
    status: 409,
    retryable: false,
    message: "The proposals changed; reload and try again.",
  },
  "retro.not_open": {
    status: 409,
    retryable: false,
    message: "That proposal was already decided.",
  },
  "retro.needs_review": {
    status: 409,
    retryable: false,
    message: "This proposal needs your review: open it and read the full preview first.",
  },
  "retro.capture_off": {
    status: 409,
    retryable: false,
    message: "Lesson capture is not configured, so this proposal cannot be opened.",
  },
  "retro.capture_failed": {
    status: 409,
    retryable: false,
    message: "The lesson review could not be opened; try again.",
  },
  // Configured wikis (spec 121).
  "wiki.conflict": {
    status: 409,
    retryable: false,
    message: "The wiki settings changed; reload and try again.",
  },
  "wiki.not_found": {
    status: 404,
    retryable: false,
    message: "That wiki is not configured.",
  },
  "wiki.invalid": {
    status: 400,
    retryable: false,
    message: "Those wiki settings are not valid.",
  },
  // Audit export settings (spec 123).
  "audit_export.conflict": {
    status: 409,
    retryable: false,
    message: "The audit export settings changed; reload and try again.",
  },
  "audit_export.invalid": {
    status: 400,
    retryable: false,
    message: "Those audit export settings are not valid.",
  },
  // Incidents and postmortem drafts (spec 066).
  "incident.not_found": {
    status: 404,
    retryable: false,
    message: "That incident was not found.",
  },
  "incident.conflict": {
    status: 409,
    retryable: false,
    message: "The incident changed; reload and try again.",
  },
  "incident.invalid": {
    status: 400,
    retryable: false,
    message: "That incident request is not valid.",
  },
  "incident.bad_state": {
    status: 409,
    retryable: false,
    message: "The incident is not in a state that allows this.",
  },
  "incident.source_not_found": {
    status: 404,
    retryable: false,
    message: "The alert group or Inbox item to declare from was not found.",
  },
  "incident.not_deletable": {
    status: 409,
    retryable: false,
    message: "An incident with notes or plans cannot be deleted.",
  },
  "postmortem.not_found": {
    status: 404,
    retryable: false,
    message: "That incident has no postmortem draft.",
  },
  "postmortem.no_store": {
    status: 409,
    retryable: false,
    message: "No knowledge store is configured to file postmortems in.",
  },
  "postmortem.store_failed": {
    status: 502,
    retryable: false,
    message: "The knowledge store did not take the postmortem.",
  },
  "postmortem.confirm_replace": {
    status: 409,
    retryable: false,
    message: "A postmortem is already filed; confirm to replace it.",
  },
  // Backup skip list (spec 081).
  "backup_skip.conflict": {
    status: 409,
    retryable: false,
    message: "The skip list changed; reload and try again.",
  },
  "backup_skip.not_found": {
    status: 404,
    retryable: false,
    message: "That disk is not on the skip list.",
  },
  "backup_skip.invalid": {
    status: 400,
    retryable: false,
    message: "That skip list entry is not valid.",
  },
  // A plan warning the approval did not override (spec 081 D10).
  "plan.warning-not-overridden": {
    status: 422,
    retryable: false,
    message: "The plan has a warning that must be overridden on the plan page.",
  },
  // A plan the guard tainted, approved anywhere but the plan page (spec 173 D8).
  "plan.taint-not-reviewed": {
    status: 422,
    retryable: false,
    message: "The guard flagged this plan; open the plan page to review and approve it.",
  },
  // Authorization (spec 113, ADR-0100).
  "authz.denied": {
    status: 403,
    retryable: false,
    message: "Your role does not allow that.",
  },
  "authz.last_owner": {
    status: 409,
    retryable: false,
    message: "At least one owner must remain.",
  },
  // Expiry watch (spec 065).
  "expiry.conflict": {
    status: 409,
    retryable: false,
    message: "The expiry windows changed; reload and try again.",
  },
  "expiry.invalid": {
    status: 400,
    retryable: false,
    message: "Those expiry windows are not valid.",
  },
  "expiry.not_configured": {
    status: 409,
    retryable: false,
    message: "No expiry source is configured.",
  },
  // MCP auth gateway (spec 077). The `gateway.*` codes travel in the gateway route's refusals and
  // as the `data` of a JSON-RPC error; `mcp_upstream.*` belong to the Settings API.
  "gateway.unknown_upstream": {
    status: 404,
    retryable: false,
    message: "That MCP server is not known to the gateway.",
  },
  "gateway.upstream_disabled": {
    status: 404,
    retryable: false,
    message: "That MCP server is disabled.",
  },
  "gateway.not_allowed": {
    status: 403,
    retryable: false,
    message: "This key may not reach that MCP server.",
  },
  "gateway.tool_not_allowed": {
    status: 403,
    retryable: false,
    message: "The gateway policy does not allow that tool.",
  },
  "gateway.method_not_allowed": {
    status: 405,
    retryable: false,
    message: "The gateway does not relay that method.",
  },
  "gateway.upstream_unreachable": {
    status: 502,
    retryable: true,
    message: "The MCP server could not be reached.",
  },
  "gateway.upstream_timeout": {
    status: 504,
    retryable: true,
    message: "The MCP server did not answer in time.",
  },
  "gateway.upstream_error": {
    status: 502,
    retryable: false,
    message: "The MCP server answered with an error.",
  },
  // MCP revision 2026-07-28 on the gateway (spec 175): header check, task handles, guard.
  "gateway.header_mismatch": {
    status: 400,
    retryable: false,
    message: "The MCP request headers do not match the request body.",
  },
  "gateway.task_not_yours": {
    status: 403,
    retryable: false,
    message: "That task was not started by this caller.",
  },
  // Bundles, hooks and rate limits (spec 178).
  "gateway.not_in_bundle": {
    status: 400,
    retryable: false,
    message: "That tool is not part of this bundle.",
  },
  "gateway.hook_refused": {
    status: 403,
    retryable: false,
    message: "A gateway hook refused this call.",
  },
  "gateway.rate_limited": {
    status: 429,
    retryable: true,
    message: "Too many calls; slow down and try again shortly.",
  },
  // Delegated credentials (spec 180 D9): the exchange failed, or the identity provider said no.
  "delegation.unavailable": {
    status: 502,
    retryable: true,
    message: "A delegated credential for the upstream could not be obtained.",
  },
  "delegation.refused": {
    status: 403,
    retryable: false,
    message: "The identity provider refused a delegated credential for this call.",
  },
  "mcp_bundle.conflict": {
    status: 409,
    retryable: false,
    message: "The bundle changed; reload and try again.",
  },
  "mcp_bundle.not_found": { status: 404, retryable: false, message: "That bundle is not set up." },
  "mcp_bundle.invalid": {
    status: 422,
    retryable: false,
    message: "Those bundle settings are not valid.",
  },
  // The sandbox (spec 181, ADR-0136).
  "sandbox.not_configured": {
    status: 404,
    retryable: false,
    message: "Sandboxes are not set up.",
  },
  "sandbox.not_found": { status: 404, retryable: false, message: "That sandbox is not known." },
  "sandbox.limit": {
    status: 429,
    retryable: true,
    message: "Too many sandboxes are open; try again shortly.",
  },
  "sandbox.image_not_allowed": {
    status: 422,
    retryable: false,
    message: "That sandbox image is not on the allowed list.",
  },
  "sandbox.invalid": {
    status: 422,
    retryable: false,
    message: "That sandbox request is not valid.",
  },
  "sandbox.unavailable": {
    status: 502,
    retryable: true,
    message: "The sandbox could not be reached.",
  },
  // Tool gateway as its own role (spec 171, ADR-0127 decision 7): the app could not reach it.
  "gateway.unavailable": {
    status: 503,
    retryable: true,
    message: "The tool gateway can't be reached right now.",
  },
  // Guard port (spec 173): a relayed tool result the guard held back.
  "guard.blocked": {
    status: 422,
    retryable: false,
    message: "The guard held that result back.",
  },
  "mcp_upstream.conflict": {
    status: 409,
    retryable: false,
    message: "The MCP server settings changed; reload and try again.",
  },
  "mcp_upstream.not_found": {
    status: 404,
    retryable: false,
    message: "That MCP server is not set up.",
  },
  "mcp_upstream.read_only": {
    status: 409,
    retryable: false,
    message: "MCP servers cannot be changed in this mode.",
  },
  "mcp_upstream.invalid": {
    status: 400,
    retryable: false,
    message: "Those MCP server settings are not valid.",
  },
  // Pass-through tools (spec 078, ADR-0071). Gateway codes of a call pass through unchanged.
  "ext.not_offered": {
    status: 404,
    retryable: false,
    message: "That tool is not offered. Turn it on in Settings, under MCP servers.",
  },
  "ext.schema_invalid": {
    status: 422,
    retryable: false,
    message: "The server's description of that tool's input is not usable, so it is not offered.",
  },
  "ext.arguments_invalid": {
    status: 400,
    retryable: false,
    message: "The arguments do not match the tool's input schema.",
  },
  // Dependency map and blast radius (spec 055).
  "dependencies.bad_entity": {
    status: 400,
    retryable: false,
    message: "That is not a valid entity key.",
  },
  "dependencies.not_found": {
    status: 404,
    retryable: false,
    message: "That entity is not in the dependency graph.",
  },
  // Agent runs (spec 052).
  "agent.run_finished": {
    status: 409,
    retryable: false,
    message: "The run has already finished.",
  },
  // Storage health (spec 060).
  "storage.bad_share": {
    status: 400,
    retryable: false,
    message: "That is not a valid share key.",
  },
  "storage.unknown_share": {
    status: 404,
    retryable: false,
    message: "That share is not known.",
  },
  "storage.unknown_instance": {
    status: 404,
    retryable: false,
    message: "That storage instance is not configured.",
  },
  "storage.no_remount": {
    status: 409,
    retryable: false,
    message: "This mount probe cannot remount.",
  },
  // Declared shares (spec 082): a file entry can be disabled, not deleted (ADR-0043).
  "storage.share_from_file": {
    status: 409,
    retryable: false,
    message: "That share is declared in the deployment file; disable it instead of removing it.",
  },
  // Host hygiene (spec 048).
  "hygiene.bad_entity": {
    status: 400,
    retryable: false,
    message: "That is not a valid host entity (vm:<vmid> or node:<name>).",
  },
  // VM console and resources (spec 062).
  "vm.disk_shrink": {
    status: 422,
    retryable: false,
    message: "A disk can only be grown, not shrunk.",
  },
  "vm.disk_ceiling": {
    status: 422,
    retryable: false,
    message: "That size is above the configured disk ceiling.",
  },
  "console.unavailable": {
    status: 409,
    retryable: false,
    message: "A console is not available for this VM.",
  },
  "console.busy": {
    status: 409,
    retryable: false,
    message: "You already have a console open on this VM.",
  },
  // Central log store (spec 061).
  "logs.bad_query": {
    status: 400,
    retryable: false,
    message: "That log query is not valid.",
  },
  "logs.unplaced_entity": {
    status: 400,
    retryable: false,
    message: "That entity cannot be placed on the log store's labels.",
  },
  "logs.store_refused": {
    status: 502,
    retryable: true,
    message: "The log store refused the query.",
  },
  "logs.no_native": {
    status: 409,
    retryable: false,
    message: "This log store does not run native queries.",
  },
  "logs.draft_failed": {
    status: 502,
    retryable: true,
    message: "Could not read that question.",
  },
  // Desired vs actual (spec 056).
  "drift.not_found": {
    status: 404,
    retryable: false,
    message: "No desired-state source or runtime knows that stack.",
  },
  // Secret inventory (spec 057).
  "secrets.bad_entity": {
    status: 400,
    retryable: false,
    message: "That is not a valid stack or service key.",
  },
  // Deploy a stack (spec 058).
  "deploy.no_runner": {
    status: 409,
    retryable: false,
    message: "No deploy runner serves that stack.",
  },
  "deploy.up_to_date": {
    status: 409,
    retryable: false,
    message: "The stack already runs the declared revision.",
  },
  "deploy.bad_entity": {
    status: 400,
    retryable: false,
    message: "That is not a valid stack key (host/stack).",
  },
  // Proxy routes and DNS records (spec 074).
  "routes.up_to_date": {
    status: 409,
    retryable: false,
    message: "Every declared route is already in sync.",
  },
  "dns.up_to_date": {
    status: 409,
    retryable: false,
    message: "Every declared record is already in sync.",
  },
  "network.unknown_instance": {
    status: 404,
    retryable: false,
    message: "That proxy or DNS instance is not configured.",
  },
  // Image updates (spec 075).
  "image.up_to_date": {
    status: 409,
    retryable: false,
    message: "The declared lines already use the candidate tag.",
  },
  "image.not_literal": {
    status: 422,
    retryable: false,
    message: "An image line is written with a variable, so its tag cannot be changed here.",
  },
  "image.has_proposal": {
    status: 409,
    retryable: false,
    message: "This update already has a pull request.",
  },
  "image.unknown": { status: 404, retryable: false, message: "That image update is not known." },
  // Provision a VM through IaC (spec 076).
  "vm.name_taken": {
    status: 409,
    retryable: false,
    message: "A VM or an open proposal already uses that name.",
  },
  "vm.field_invalid": {
    status: 400,
    retryable: false,
    message: "A field of the new VM is not valid.",
  },
  "vm.template_missing": {
    status: 409,
    retryable: false,
    message: "The profile's template file is missing on its base branch.",
  },
  "iac.behind": {
    status: 409,
    retryable: false,
    message: "The workspace checkout is behind the merge revision.",
  },
  "iac.plan_stale": {
    status: 409,
    retryable: false,
    message: "The saved plan is stale; plan again.",
  },
  "iac.plan_failed": {
    status: 502,
    retryable: false,
    message: "The IaC tool could not plan the change.",
  },
  "iac.apply_unsupported": {
    status: 422,
    retryable: false,
    message: "This IaC runner cannot plan or apply.",
  },
  // Credential broker (spec 115, ADR-0101): the apply could not get a short-lived credential.
  "credentials.unavailable": {
    status: 503,
    retryable: true,
    message: "A credential for this change could not be issued; nothing was changed.",
  },
} as const satisfies Record<
  string,
  { readonly status: number; readonly retryable: boolean; readonly message: string }
>;

export type ErrorCode = keyof typeof ERROR_CODES;

export const errorCodeSchema = z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]);

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const statusOf = (code: ErrorCode): (typeof ERROR_CODES)[ErrorCode]["status"] =>
  ERROR_CODES[code].status;
export const isRetryable = (code: ErrorCode): boolean => ERROR_CODES[code].retryable;
export const defaultMessage = (code: ErrorCode): string => ERROR_CODES[code].message;

/** Builds the one JSON error body. `message` defaults to the code's fixed sentence. */
export const errorEnvelope = (
  code: ErrorCode,
  message?: string,
  details?: unknown,
): ErrorEnvelope => ({
  error: {
    code,
    message: message ?? ERROR_CODES[code].message,
    ...(details !== undefined ? { details } : {}),
  },
});

/** The paths and messages of a zod failure, for an envelope's `details`. Never carries input values. */
export const issueDetails = (error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): { issues: { path: (string | number)[]; message: string }[] } => ({
  issues: error.issues.map((i) => ({
    path: i.path.map((p) => (typeof p === "number" ? p : String(p))),
    message: i.message,
  })),
});
