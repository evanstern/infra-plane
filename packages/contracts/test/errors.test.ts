import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  type ErrorCode,
  errorCodeSchema,
  errorEnvelope,
  errorEnvelopeSchema,
  isRetryable,
  statusOf,
} from "../src/index.js";

// The operator-approved registry (specs/025-contracts/spec.md).
const APPROVED: Record<string, readonly [number, boolean]> = {
  unauthenticated: [401, false],
  "csrf-failed": [403, false],
  "not-operator": [403, false],
  forbidden: [403, false],
  "not-found": [404, false],
  "bad-input": [400, false],
  "timeline.invalid_filter": [400, false],
  "timeline.invalid_cursor": [400, false],
  "incident.not_found": [404, false],
  "incident.conflict": [409, false],
  "incident.invalid": [400, false],
  "incident.bad_state": [409, false],
  "incident.source_not_found": [404, false],
  "incident.not_deletable": [409, false],
  "postmortem.not_found": [404, false],
  "postmortem.no_store": [409, false],
  "postmortem.store_failed": [502, false],
  "postmortem.confirm_replace": [409, false],
  unsupported: [422, false],
  "precheck-failed": [422, false],
  "not-pending": [409, false],
  "stale-version": [409, false],
  "not-approved": [409, false],
  rejected: [409, false],
  expired: [409, false],
  invalid: [409, false],
  "already-claimed": [409, false],
  "already-applied": [409, false],
  drift: [409, false],
  "turn-limit": [409, false],
  "turn-running": [409, true],
  "sign-in-failed": [502, false],
  unreachable: [503, true],
  "store-unavailable": [503, true],
  "model-unavailable": [503, true],
  internal: [500, false],
  "runtime.host_not_found": [404, false],
  "runtime.workload_not_found": [404, false],
  "runtime.unsupported": [409, false],
  "runtime.unreachable": [502, true],
  "health.bad_entity": [400, false],
  "alerts.bad_token": [401, false],
  "alerts.bad_payload": [400, false],
  "alerts.unknown_sender": [404, false],
  "alerts.too_large": [413, false],
  "alerts.rate_limited": [429, true],
  "rate-limited": [429, true],
  "alerts.unknown_group": [404, false],
  "alerts.unknown_notifier": [404, false],
  "alerts.unknown_detector": [404, false],
  "hygiene.bad_entity": [400, false],
  "catalog.conflict": [409, false],
  "catalog.not_found": [404, false],
  "catalog.read_only": [409, false],
  "catalog.invalid": [400, false],
  "host_access.conflict": [409, false],
  "host_access.not_found": [404, false],
  "host_access.read_only": [409, false],
  "host_access.invalid": [400, false],
  "models.conflict": [409, false],
  "models.not_found": [404, false],
  "models.invalid": [400, false],
  "models.not_local": [409, false],
  "models.in_use": [409, false],
  "models.unavailable": [409, false],
  "evals.draft_not_found": [404, false],
  "evals.draft_conflict": [409, false],
  "evals.draft_invalid": [400, false],
  "evals.source_invalid": [422, false],
  "evals.set_not_writable": [409, false],
  "evals.matrix_invalid": [400, false],
  "memory.conflict": [409, false],
  "memory.not_pending": [409, false],
  "memory.needs_review": [409, false],
  "memory.blocked": [409, false],
  "memory.undo_expired": [409, false],
  "retro.conflict": [409, false],
  "retro.not_open": [409, false],
  "retro.needs_review": [409, false],
  "wiki.conflict": [409, false],
  "wiki.not_found": [404, false],
  "wiki.invalid": [400, false],
  "audit_export.conflict": [409, false],
  "audit_export.invalid": [400, false],
  "expiry.conflict": [409, false],
  "expiry.invalid": [400, false],
  "expiry.not_configured": [409, false],
  "gateway.unknown_upstream": [404, false],
  "gateway.upstream_disabled": [404, false],
  "gateway.not_allowed": [403, false],
  "gateway.tool_not_allowed": [403, false],
  "gateway.method_not_allowed": [405, false],
  "gateway.header_mismatch": [400, false],
  "gateway.task_not_yours": [403, false],
  "gateway.upstream_unreachable": [502, true],
  "gateway.upstream_timeout": [504, true],
  "gateway.upstream_error": [502, false],
  "gateway.unavailable": [503, true],
  "gateway.not_in_bundle": [400, false],
  "gateway.hook_refused": [403, false],
  "gateway.rate_limited": [429, true],
  "delegation.unavailable": [502, true],
  "delegation.refused": [403, false],
  "mcp_bundle.conflict": [409, false],
  "mcp_bundle.not_found": [404, false],
  "mcp_bundle.invalid": [422, false],
  "guard.blocked": [422, false],
  "backup_skip.conflict": [409, false],
  "backup_skip.not_found": [404, false],
  "backup_skip.invalid": [400, false],
  "plan.warning-not-overridden": [422, false],
  "plan.taint-not-reviewed": [422, false],
  "authz.denied": [403, false],
  "authz.last_owner": [409, false],
  "mcp_upstream.conflict": [409, false],
  "mcp_upstream.not_found": [404, false],
  "mcp_upstream.read_only": [409, false],
  "mcp_upstream.invalid": [400, false],
  "ext.not_offered": [404, false],
  "ext.schema_invalid": [422, false],
  "ext.arguments_invalid": [400, false],
  "dependencies.bad_entity": [400, false],
  "dependencies.not_found": [404, false],
  "agent.run_finished": [409, false],
  "vm.disk_shrink": [422, false],
  "vm.disk_ceiling": [422, false],
  "console.unavailable": [409, false],
  "console.busy": [409, false],
  "logs.bad_query": [400, false],
  "logs.unplaced_entity": [400, false],
  "logs.store_refused": [502, true],
  "logs.no_native": [409, false],
  "logs.draft_failed": [502, true],
  "storage.bad_share": [400, false],
  "storage.unknown_share": [404, false],
  "storage.unknown_instance": [404, false],
  "storage.no_remount": [409, false],
  "storage.share_from_file": [409, false],
  "drift.not_found": [404, false],
  "secrets.bad_entity": [400, false],
  "deploy.no_runner": [409, false],
  "deploy.up_to_date": [409, false],
  "deploy.bad_entity": [400, false],
  "routes.up_to_date": [409, false],
  "dns.up_to_date": [409, false],
  "network.unknown_instance": [404, false],
  "image.up_to_date": [409, false],
  "image.not_literal": [422, false],
  "image.has_proposal": [409, false],
  "image.unknown": [404, false],
  "vm.name_taken": [409, false],
  "vm.field_invalid": [400, false],
  "vm.template_missing": [409, false],
  "iac.behind": [409, false],
  "iac.plan_stale": [409, false],
  "iac.plan_failed": [502, false],
  "iac.apply_unsupported": [422, false],
  "credentials.unavailable": [503, true],
  "household.note_invalid": [400, false],
};

describe("error registry", () => {
  it("holds exactly the approved codes", () => {
    expect(Object.keys(ERROR_CODES).sort()).toEqual(Object.keys(APPROVED).sort());
    expect(errorCodeSchema.options.slice().sort()).toEqual(Object.keys(APPROVED).sort());
  });

  it.each(Object.entries(APPROVED))("%s has status and retryable flag", (code, [status, retry]) => {
    expect(statusOf(code as ErrorCode)).toBe(status);
    expect(isRetryable(code as ErrorCode)).toBe(retry);
  });

  it.each(Object.keys(APPROVED))("%s has a non-empty fixed message", (code) => {
    expect(ERROR_CODES[code as ErrorCode].message.length).toBeGreaterThan(0);
  });
});

describe("error envelope", () => {
  it("round-trips through its schema", () => {
    const env = errorEnvelope("stale-version", "changed", { field: "x" });
    expect(errorEnvelopeSchema.parse(JSON.parse(JSON.stringify(env)))).toEqual(env);
  });

  it("defaults the message and omits absent details", () => {
    expect(errorEnvelope("internal")).toEqual({
      error: { code: "internal", message: ERROR_CODES.internal.message },
    });
  });

  it("rejects a code outside the registry", () => {
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: "not_found", message: "x" } }).success,
    ).toBe(false);
    expect(errorEnvelopeSchema.safeParse({ error: "not found" }).success).toBe(false);
  });
});
