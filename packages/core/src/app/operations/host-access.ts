// Host access operations (spec 064 D6, ADR-0043): host_access_list reads the effective hosts with
// each field's source and status, and is offered to agents. The four writes change only
// infra-plane's own `host-access` records (never a host), are `record` operations an operator
// confirms, and stay out of every agent set (OPERATOR_ONLY_OPERATIONS). A write declares a preview
// and an inverse; a stale version is `host_access.conflict`. Keys appear by name only.
import {
  hostAccessPutRequestSchema,
  hostAccessVersionRequestSchema,
  hostEntitySchema,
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
const CONFIGURED = { port: "hostAccess", feature: "configured" } as const;
const WRITABLE = { port: "hostAccess", feature: "write" } as const;
const entity = hostEntitySchema.describe("The host entity: vm:<vmid> or node:<name>.");

const serviceOf = (services: OperationServices) => {
  if (!services.hostAccess) {
    throw new GateError("unsupported", "Host access is not configured.");
  }
  return services.hostAccess;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** The one `host-access` record a write would touch, read as it is now. Read-only. */
const accessPreview = async (
  { services }: OperationContext,
  id: string,
  summary: string,
  mustExist: boolean,
): Promise<RecordPreview> => {
  const host = await gated(() => serviceOf(services).get(id));
  if (mustExist && !host) {
    throw refusalOf(new GateError("host_access.not_found", "That host is not set up for access."));
  }
  return {
    summary,
    reasonRequired: false,
    records: [{ kind: "host-access", id, label: id, state: host?.status ?? "new" }],
  };
};

export const hostAccessList = defineOperation({
  id: "host_access_list",
  description:
    "Lists how infra-plane logs in to each host: address, port, the read-only hygiene account and " +
    "the optional patch account, each with the name of the key it uses (never the key itself), " +
    "the known-hosts state, whether the host is enabled, where each field comes from (the hosts " +
    "file or the app), and a status: ok, key-not-available:<NAME>, host-key-unknown or disabled.",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await serviceOf(services).list()) })),
});

export const hostAccessSet = defineOperation({
  id: "host_access_set",
  description:
    "Creates or changes the app's settings for one host (a record write; the operator confirms " +
    "it). Send the fields the app should override; the rest come from the hosts file. Keys are " +
    "named by environment variable, never pasted. `expectedVersion` is the version that was " +
    "read, or null to create. Refused when it is stale (host_access.conflict). Undo drops the " +
    "app's settings for the host (host_access_reset).",
  input: hostAccessPutRequestSchema.extend({ entity }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ entity: a.entity }) },
  preview: (ctx, a) =>
    accessPreview(ctx, a.entity, `Set the access settings of ${a.entity}`, false),
  inverse: { operation: "host_access_reset", input: (a) => ({ entity: a.entity }) },
  run: ({ services, actor }, { entity: e, expectedVersion, ...fields }) =>
    gated(async () => ({ ...(await serviceOf(services).set(actor, e, fields, expectedVersion)) })),
});

export const hostAccessDisable = defineOperation({
  id: "host_access_disable",
  description:
    "Stops collecting from and patching one host without deleting its settings (a record " +
    "write). A host from the hosts file can be disabled this way too. Undo enables it again.",
  input: hostAccessVersionRequestSchema.extend({ entity }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ entity: a.entity }) },
  preview: (ctx, a) => accessPreview(ctx, a.entity, `Disable access to ${a.entity}`, true),
  inverse: { operation: "host_access_enable", input: (a) => ({ entity: a.entity }) },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).disable(actor, a.entity, a.expectedVersion)),
    })),
});

export const hostAccessEnable = defineOperation({
  id: "host_access_enable",
  description: "Turns a disabled host back on (a record write). Undo disables it again.",
  input: hostAccessVersionRequestSchema.extend({ entity }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ entity: a.entity }) },
  preview: (ctx, a) => accessPreview(ctx, a.entity, `Enable access to ${a.entity}`, true),
  inverse: { operation: "host_access_disable", input: (a) => ({ entity: a.entity }) },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).enable(actor, a.entity, a.expectedVersion)),
    })),
});

export const hostAccessReset = defineOperation({
  id: "host_access_reset",
  description:
    "Drops the app's settings for one host (a record write). A host from the hosts file falls " +
    "back to the file's entry; a host that exists only in the app is removed. Undo puts the " +
    "dropped settings back.",
  input: hostAccessVersionRequestSchema.extend({ entity }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ entity: a.entity }) },
  preview: (ctx, a) =>
    accessPreview(ctx, a.entity, `Drop the app's access settings for ${a.entity}`, true),
  inverse: {
    operation: "host_access_set",
    input: (a, r) => ({
      entity: a.entity,
      expectedVersion: null,
      ...((r as { removed?: Record<string, unknown> }).removed ?? {}),
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => {
      const r = await serviceOf(services).reset(actor, a.entity, a.expectedVersion);
      return { entity: a.entity, removed: r.removed, host: r.host };
    }),
});
