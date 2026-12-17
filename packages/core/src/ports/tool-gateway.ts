// Tool gateway ports (spec 171 D2, ADR-0127): how the app reaches the MCP gateway. The gateway is a
// separate package (`@infra-plane/gateway`) the app never imports; it reaches it only through the
// two ports below, which the core declares itself. In one process the gateway's own service objects
// satisfy both structurally; in the two-container deployment `ToolGatewayPort` is an HTTP adapter
// (`@infra-plane/tool-gateway-http`) and `GatewayAdminPort` stays in process over the shared store.
import type {
  ErrorCode,
  ExtCallOutcome,
  ExtCallRequest,
  ExtCatalog,
  McpBundleFields,
  McpBundleList,
  McpBundleView,
  McpUpstreamCheckResult,
  McpUpstreamFields,
  McpUpstreamList,
  McpUpstreamView,
} from "@infra-plane/contracts";
import type { Actor } from "../domain/audit.js";

/** Pass-through calls: the catalog of offered tools and one call (spec 078). */
export interface ToolGatewayPort {
  /** Every configured offer with its state now. Throws `ToolGatewayError` when unreachable. */
  extCatalog(): Promise<ExtCatalog>;
  /** One pass-through call, audited by the gateway. An unreachable gateway is an outcome, not a throw. */
  callExt(request: ExtCallRequest): Promise<ExtCallOutcome>;
}

/** The upstream registry the operator edits (spec 077 D3, D9, D10). */
export interface GatewayAdminPort {
  list(): Promise<McpUpstreamList>;
  get(name: string): Promise<McpUpstreamView | null>;
  /** Operator only. `expectedVersion` null creates; a number must match the stored version. */
  set(
    actor: Actor,
    name: string,
    fields: McpUpstreamFields,
    expectedVersion: number | null,
  ): Promise<McpUpstreamView>;
  disable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpUpstreamView>;
  enable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpUpstreamView>;
  reset(
    actor: Actor,
    name: string,
    expectedVersion?: number | null,
  ): Promise<{ removed: McpUpstreamFields; upstream: McpUpstreamView | null }>;
  /** `initialize` then `tools/list`, shown with the policy's verdict on each tool. Stores nothing. */
  check(name: string): Promise<McpUpstreamCheckResult>;
}

/** The bundle registry the operator edits (spec 178 D1), beside the upstream registry. */
export interface GatewayBundleAdminPort {
  list(): Promise<McpBundleList>;
  get(name: string): Promise<McpBundleView | null>;
  set(
    actor: Actor,
    name: string,
    fields: McpBundleFields,
    expectedVersion: number | null,
  ): Promise<McpBundleView>;
  disable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpBundleView>;
  enable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpBundleView>;
  reset(
    actor: Actor,
    name: string,
    expectedVersion?: number | null,
  ): Promise<{ removed: McpBundleFields; bundle: McpBundleView | null }>;
}

/** The tool gateway could not be reached (spec 171 D8): `code` is always `gateway.unavailable`. */
export class ToolGatewayError extends Error {
  readonly code: ErrorCode = "gateway.unavailable";
  constructor(
    message = "The tool gateway can't be reached right now.",
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ToolGatewayError";
  }
}

export const isToolGatewayUnavailable = (err: unknown): err is ToolGatewayError =>
  err instanceof ToolGatewayError ||
  (err instanceof Error && (err as Error & { code?: unknown }).code === "gateway.unavailable");

/**
 * A refusal the gateway package raised (its `GatewayError`): an error named `GatewayError` that
 * carries a contracts error code. The core cannot import that class, so it reads the shape.
 */
export const isGatewayRefusal = (err: unknown): err is Error & { readonly code: ErrorCode } =>
  err instanceof Error &&
  err.name === "GatewayError" &&
  typeof (err as Error & { code?: unknown }).code === "string";
