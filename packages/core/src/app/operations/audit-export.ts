// Audit export operations (spec 123, ADR-0111), after host access (spec 064): audit_export_status
// reads where audit spans are pushed, the cursor and the last error, and is offered to agents once
// an export is configured. audit_export_set and audit_export_reset change only infra-plane's own
// `audit-export` record (never a collector), are `record` operations an operator confirms, and stay
// out of every agent set (OPERATOR_ONLY_OPERATIONS). A write declares a preview and an inverse; a
// stale version is `audit_export.conflict`. Headers appear by reference name only.
import {
  auditExportPutRequestSchema,
  auditExportVersionRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "auditExport", feature: "configured" } as const;
const WRITABLE = { port: "auditExport", feature: "write" } as const;

const serviceOf = (services: OperationServices) => {
  if (!services.auditExport) {
    throw new GateError("unsupported", "Audit export is not configured.");
  }
  return services.auditExport;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** The one `audit-export` record a write would touch, read as it is now. Read-only. */
const exportPreview = async (
  { services }: OperationContext,
  summary: string,
  mustExist: boolean,
): Promise<RecordPreview> => {
  const now = await gated(() => serviceOf(services).status());
  if (mustExist && now.recordVersion === null) {
    return {
      summary: "The app holds no audit export settings; the file's settings stand",
      reasonRequired: false,
      records: [
        { kind: "audit-export", id: "settings", label: "audit export", state: "unchanged" },
      ],
    };
  }
  return {
    summary,
    reasonRequired: false,
    records: [
      {
        kind: "audit-export",
        id: "settings",
        label: "audit export",
        state: now.recordVersion === null ? "new" : now.status,
      },
    ],
  };
};

export const auditExportStatus = defineOperation({
  id: "audit_export_status",
  description:
    "Reads where the audit log is pushed as OpenTelemetry GenAI spans: whether the push is on, " +
    "the adapter, the collector endpoint, each header by the name of its secret reference (never " +
    "the value) with set or missing, the interval and settle window, the cursor (the seq of the " +
    "newest exported row), the last push, the last error and whether tool arguments are exported. " +
    "The audit table stays the record of truth; spans are derived from it.",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await serviceOf(services).status()) })),
});

export const auditExportSet = defineOperation({
  id: "audit_export_set",
  description:
    "Changes the app's settings for the audit span push (a record write; the operator confirms " +
    "it). Send the fields the app should override: adapter (otlp-http), endpoint, headers " +
    "(each a name and a secret reference: env, the name of an environment variable, or file, a " +
    "path; never the value), serviceName, intervalSec, settleSec, batchRows, backfill and " +
    "enabled. The rest come from the audit export file. `expectedVersion` is the version that " +
    "was read, or null to create. Refused when it is stale (audit_export.conflict). Undo drops " +
    "the app's settings (audit_export_reset).",
  input: auditExportPutRequestSchema,
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: () => ({ setting: "audit-export" }) },
  preview: (ctx) => exportPreview(ctx, "Change the audit export settings", false),
  inverse: { operation: "audit_export_reset", input: () => ({}) },
  run: ({ services, actor }, { expectedVersion, ...fields }) =>
    gated(async () => ({ ...(await serviceOf(services).set(actor, fields, expectedVersion)) })),
});

export const auditExportReset = defineOperation({
  id: "audit_export_reset",
  description:
    "Drops the app's settings for the audit span push (a record write); the audit export file's " +
    "settings stand. The cursor is kept. Undo puts the dropped settings back.",
  input: auditExportVersionRequestSchema,
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: () => ({ setting: "audit-export" }) },
  preview: (ctx) => exportPreview(ctx, "Drop the app's audit export settings", true),
  inverse: {
    operation: "audit_export_set",
    input: (_a, r) => ({
      expectedVersion: null,
      ...((r as { removed?: Record<string, unknown> }).removed ?? {}),
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => {
      const r = await serviceOf(services).reset(actor, a.expectedVersion);
      return { removed: r.removed, settings: r.settings };
    }),
});

export const auditExportOperations = [auditExportStatus, auditExportSet, auditExportReset];
