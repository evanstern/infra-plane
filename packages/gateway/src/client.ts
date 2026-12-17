// Shared helpers for talking to an upstream through its port (ADR-0070): building the target with
// header values resolved from the environment, and listing every page of `tools/list`. A header
// value is read here, handed to the port in the target, and kept nowhere else.
import type { UpstreamHeader } from "@infra-plane/contracts";
import { gatewayMeta, withMeta } from "./era.js";
import { toolsOfReply, type UpstreamTool } from "./policy.js";
import {
  type JsonRpcMessage,
  type McpSendOptions,
  McpUpstreamError,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "./ports/mcp-upstream.js";

/** Reads one environment variable by name; injected so tests need no real environment. */
export type UpstreamEnvReader = (name: string) => string | undefined;

/** An upstream's effective settings as the relay and Check use them: names only for secrets. */
export interface EffectiveUpstream {
  readonly name: string;
  readonly url: string;
  readonly transport: string;
  readonly enabled: boolean;
  readonly description: string;
  readonly headers: readonly UpstreamHeader[];
  readonly timeoutMs: number;
  readonly policy: import("@infra-plane/contracts").ToolPolicy;
  readonly allowTools: readonly string[];
  /** Tools offered as `ext.<name>.<tool>` with the operator's effect class (spec 078). */
  readonly offered: readonly import("@infra-plane/contracts").ExtOffered[];
  /** Rate limits (spec 178 D4); empty: only the global defaults apply. */
  readonly limits: import("@infra-plane/contracts").GatewayLimits;
  /** Delegated credentials (spec 180 D4); absent: the configured headers, as before. */
  readonly delegation?: import("@infra-plane/contracts").UpstreamDelegation;
}

export type BuiltTarget =
  | { readonly ok: true; readonly target: McpUpstreamTarget }
  /** Variable names (never values) that a header needs and are not set. */
  | { readonly ok: false; readonly missing: readonly string[] };

export const buildTarget = (up: EffectiveUpstream, readEnv: UpstreamEnvReader): BuiltTarget => {
  const headers: Record<string, string> = {};
  const missing: string[] = [];
  for (const h of up.headers) {
    const v = h.valueRef.kind === "env" ? readEnv(h.valueRef.name) : undefined;
    if (v === undefined || v === "") missing.push(h.valueRef.name);
    else headers[h.name] = v;
  }
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    target: { name: up.name, url: up.url, headers, timeoutMs: up.timeoutMs },
  };
};

export const adapterFor = (
  adapters: Readonly<Record<string, McpUpstreamPort>>,
  transport: string,
): McpUpstreamPort => {
  const a = adapters[transport];
  if (!a) throw new McpUpstreamError("error", `no adapter for transport "${transport}"`);
  return a;
};

const MAX_PAGES = 20;

/** Every tool of the upstream, following `nextCursor`. Throws McpUpstreamError. */
export const listAllTools = async (
  port: McpUpstreamPort,
  target: McpUpstreamTarget,
  options: McpSendOptions = {},
  /** Send each page as a 2026-07-28 request (per-request `_meta`, no session). */
  modern = false,
): Promise<UpstreamTool[]> => {
  const out: UpstreamTool[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const plain: JsonRpcMessage = {
      jsonrpc: "2.0",
      id: `gateway-tools-${page}`,
      method: "tools/list",
      ...(cursor ? { params: { cursor } } : {}),
    };
    const request = modern ? withMeta(plain, gatewayMeta()) : plain;
    const res = await port.send(target, request, options);
    if (res.kind !== "response") throw new McpUpstreamError("error", "tools/list was not answered");
    if (res.message.error) {
      throw new McpUpstreamError("error", `tools/list failed (code ${res.message.error.code})`);
    }
    const parsed = toolsOfReply(res.message);
    if (!parsed) throw new McpUpstreamError("error", "tools/list reply has no tools");
    out.push(...parsed.tools);
    if (parsed.nextCursor === null) return out;
    cursor = parsed.nextCursor;
  }
  return out;
};
