// Model operations (spec 122 D2, ADR-0110): `model_list` reads the effective providers, roles,
// probe results, local-only switch and off-LAN report, and is offered to agents when the
// deployment has a model file. The four writes change only infra-plane's own `model-config`
// records (never a model server), are `record` operations an operator confirms, and stay out of
// every agent set (OPERATOR_ONLY_OPERATIONS). A write declares a preview and an inverse; a stale
// version is `models.conflict`. Keys appear by name only.
import {
  modelLocalOnlyRequestSchema,
  modelProviderNameSchema,
  modelProviderPutRequestSchema,
  modelRoleNameSchema,
  modelRolePutRequestSchema,
  modelVersionRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const FILE = { port: "models", feature: "file" } as const;
const WRITABLE = { port: "models", feature: "write" } as const;
const name = modelProviderNameSchema.describe("The provider's name, for example local-ollama.");

const serviceOf = (services: OperationServices) => {
  if (!services.models) throw new GateError("unsupported", "Model settings are not configured.");
  return services.models;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const modelList = defineOperation({
  id: "model_list",
  description:
    "Lists the model providers and which provider and model each role uses (answer, judge, " +
    "tools, draft), where each setting comes from (the model file or the app), whether each " +
    "model can call tools, whether local-only mode is on, the last judge check, and which " +
    "configured integrations send data off the local network. Keys appear by name only.",
  input: z.object({}),
  effect: "read",
  requires: FILE,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await serviceOf(services).list()) })),
});

export const modelProviderSet = defineOperation({
  id: "model_provider_set",
  description:
    "Creates or replaces the app's settings for one model provider (a record write; the " +
    "operator confirms it). A provider with the same name in the model file is overridden. The " +
    "key is named by environment variable (keyEnv) or file path (keyFile), never pasted. " +
    "`expectedVersion` is the version that was read, or null to create. Refused when it is stale " +
    "(models.conflict) or, in local-only mode, when the URL is not a private address " +
    "(models.not_local). Undo drops the app's settings for the provider (model_provider_remove).",
  input: modelProviderPutRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ provider: a.name }) },
  preview: async (_ctx, a) => ({
    summary: `Set the model provider ${a.name} to ${a.url}`,
    reasonRequired: false,
    records: [{ kind: "model-provider", id: a.name, label: a.name, state: "app" }],
  }),
  inverse: { operation: "model_provider_remove", input: (a) => ({ name: a.name }) },
  run: ({ services, actor }, { name: n, expectedVersion, ...fields }) =>
    gated(async () => ({
      ...(await serviceOf(services).setProvider(actor, n, fields, expectedVersion)),
    })),
});

export const modelProviderRemove = defineOperation({
  id: "model_provider_remove",
  description:
    "Drops the app's settings for one model provider (a record write). A provider from the " +
    "model file falls back to the file's entry; one that exists only in the app is removed, " +
    "unless a role still uses it (models.in_use). Undo puts the dropped settings back.",
  input: modelVersionRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ provider: a.name }) },
  preview: async (_ctx, a) => ({
    summary: `Drop the app's settings for the model provider ${a.name}`,
    reasonRequired: false,
    records: [{ kind: "model-provider", id: a.name, label: a.name, state: "app" }],
  }),
  inverse: {
    operation: "model_provider_set",
    input: (a, r) => ({
      name: a.name,
      expectedVersion: null,
      ...((r as { removed?: Record<string, unknown> }).removed ?? {}),
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).removeProvider(actor, a.name, a.expectedVersion)),
    })),
});

export const modelRoleSet = defineOperation({
  id: "model_role_set",
  description:
    "Chooses the provider and model for one role (answer, judge, tools or draft) in the app " +
    "(a record write), or drops the app's choice with `value: null`, which returns the role to " +
    "the model file's choice. A role with no choice at all uses the answer role's. Undo " +
    "restores the previous choice.",
  input: modelRolePutRequestSchema.extend({ role: modelRoleNameSchema }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ role: a.role }) },
  preview: async (_ctx, a) => ({
    summary: a.value
      ? `Use ${a.value.model} on ${a.value.provider} for the ${a.role} role`
      : `Drop the app's choice for the ${a.role} role`,
    reasonRequired: false,
    records: [{ kind: "model-role", id: a.role, label: a.role, state: a.value ? "app" : "file" }],
  }),
  inverse: {
    operation: "model_role_set",
    input: (a, r) => ({
      role: a.role,
      value: (r as { previous?: unknown }).previous ?? null,
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).setRole(actor, a.role, a.value, a.expectedVersion)),
    })),
});

export const modelLocalOnlySet = defineOperation({
  id: "model_local_only_set",
  description:
    "Turns local-only mode on or off in the app (a record write). On, every model provider " +
    "must point to a private address (loopback, private ranges, link-local, CGNAT such as a " +
    "tailnet); it is refused naming any provider that does not (models.not_local). Undo " +
    "restores the previous setting.",
  input: modelLocalOnlyRequestSchema,
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: () => ({ setting: "local-only" }) },
  preview: async (_ctx, a) => ({
    summary: a.localOnly ? "Turn local-only mode on" : "Turn local-only mode off",
    reasonRequired: false,
    records: [
      { kind: "model-setting", id: "local-only", label: "local-only", state: String(a.localOnly) },
    ],
  }),
  inverse: {
    operation: "model_local_only_set",
    input: (a, r) => ({
      localOnly: (r as { previous?: boolean | null }).previous ?? !a.localOnly,
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).setLocalOnly(actor, a.localOnly, a.expectedVersion)),
    })),
});
