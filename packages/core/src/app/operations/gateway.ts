// MCP gateway operations (spec 077 D10, ADR-0070): gateway_upstreams_list reads the servers behind
// the gateway (name, URL, enabled, policy, tool count; header variable NAMES, never values) and is
// offered to agents. The four writes change only infra-plane's own `mcp-upstream` records, are
// `record` operations an operator confirms, and stay out of every agent set
// (OPERATOR_ONLY_OPERATIONS). A write declares a preview and an inverse; a stale version is
// `mcp_upstream.conflict`.
import {
  mcpUpstreamNameSchema,
  mcpUpstreamPutRequestSchema,
  mcpUpstreamVersionRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { isGatewayRefusal } from "../../ports/tool-gateway.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "gateway", feature: "configured" } as const;
const WRITABLE = { port: "gateway", feature: "write" } as const;
const name = mcpUpstreamNameSchema.describe("The upstream's name: a lower-case slug.");

const serviceOf = (services: OperationServices) => {
  if (!services.gatewayAdmin) {
    throw new GateError("unsupported", "The MCP gateway is not configured.");
  }
  return services.gatewayAdmin;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err) || isGatewayRefusal(err)) throw refusalOf(err);
    throw err;
  }
};

/** The one `mcp-upstream` record a write would touch, read as it is now. Read-only. */
const upstreamPreview = async (
  { services }: OperationContext,
  id: string,
  summary: string,
  mustExist: boolean,
): Promise<RecordPreview> => {
  const up = await gated(() => serviceOf(services).get(id));
  if (mustExist && !up) {
    throw refusalOf(new GateError("mcp_upstream.not_found", "That MCP server is not set up."));
  }
  return {
    summary,
    reasonRequired: false,
    records: [{ kind: "mcp-upstream", id, label: id, state: up?.status ?? "new" }],
  };
};

export const gatewayUpstreamsList = defineOperation({
  id: "gateway_upstreams_list",
  description:
    "Lists the MCP servers behind infra-plane's auth gateway: name, URL, whether it is enabled, its " +
    "tool policy (readOnly, allowList or all), the tools it last listed, where each setting comes " +
    "from (the config file or the app) and a status: ok, disabled or header-missing:<NAME>. " +
    "Header values are never shown, only the names of the environment variables that hold them.",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await serviceOf(services).list()) })),
});

export const gatewayUpstreamSet = defineOperation({
  id: "gateway_upstream_set",
  description:
    "Creates or changes the app's settings for one MCP server behind the gateway (a record write; " +
    "the operator confirms it). Send the fields the app should override; the rest come from the " +
    "config file. Header values are named by environment variable, never pasted. " +
    "`expectedVersion` is the version that was read, or null to create. Refused when stale " +
    "(mcp_upstream.conflict). Undo drops the app's settings (gateway_upstream_reset).",
  input: mcpUpstreamPutRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ upstream: a.name }) },
  preview: (ctx, a) => upstreamPreview(ctx, a.name, `Set the MCP server ${a.name}`, false),
  inverse: { operation: "gateway_upstream_reset", input: (a) => ({ name: a.name }) },
  run: ({ services, actor }, { name: n, expectedVersion, ...fields }) =>
    gated(async () => ({ ...(await serviceOf(services).set(actor, n, fields, expectedVersion)) })),
});

export const gatewayUpstreamDisable = defineOperation({
  id: "gateway_upstream_disable",
  description:
    "Turns one MCP server off at the gateway without deleting its settings (a record write). A " +
    "server from the config file can be disabled this way too. Undo enables it again.",
  input: mcpUpstreamVersionRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ upstream: a.name }) },
  preview: (ctx, a) => upstreamPreview(ctx, a.name, `Disable the MCP server ${a.name}`, true),
  inverse: { operation: "gateway_upstream_enable", input: (a) => ({ name: a.name }) },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).disable(actor, a.name, a.expectedVersion)),
    })),
});

export const gatewayUpstreamEnable = defineOperation({
  id: "gateway_upstream_enable",
  description: "Turns a disabled MCP server back on (a record write). Undo disables it again.",
  input: mcpUpstreamVersionRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ upstream: a.name }) },
  preview: (ctx, a) => upstreamPreview(ctx, a.name, `Enable the MCP server ${a.name}`, true),
  inverse: { operation: "gateway_upstream_disable", input: (a) => ({ name: a.name }) },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).enable(actor, a.name, a.expectedVersion)),
    })),
});

export const gatewayUpstreamReset = defineOperation({
  id: "gateway_upstream_reset",
  description:
    "Drops the app's settings for one MCP server (a record write). A server from the config file " +
    "falls back to the file's entry; a server that exists only in the app is removed. Undo puts " +
    "the dropped settings back.",
  input: mcpUpstreamVersionRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ upstream: a.name }) },
  preview: (ctx, a) =>
    upstreamPreview(ctx, a.name, `Drop the app's settings for the MCP server ${a.name}`, true),
  inverse: {
    operation: "gateway_upstream_set",
    input: (a, r) => ({
      name: a.name,
      expectedVersion: null,
      ...((r as { removed?: Record<string, unknown> }).removed ?? {}),
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => {
      const r = await serviceOf(services).reset(actor, a.name, a.expectedVersion);
      return { name: a.name, removed: r.removed, upstream: r.upstream };
    }),
});
