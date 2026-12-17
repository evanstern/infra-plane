// Protocol era of an upstream (spec 175 D9): does it speak 2026-07-28 (stateless, per-request
// `_meta`) or the 2025 handshake? One `server/discover` decides, and the answer is cached per
// upstream address by the registry. Pure over the upstream port, so the gateway imports no adapter.
import {
  MCP_META,
  MCP_MODERN_VERSIONS,
  MCP_PROTOCOL_2026,
  MCP_TASKS_EXTENSION,
  type McpUpstreamEra,
} from "@infra-plane/contracts";
import {
  isMcpUpstreamError,
  type JsonRpcMessage,
  type McpSendOptions,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "./ports/mcp-upstream.js";

export interface UpstreamEraInfo {
  readonly era: McpUpstreamEra;
  readonly checkedAt: string;
  /** The upstream advertises the Tasks extension (2026 only). */
  readonly tasks: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The `_meta` a 2026-era request carries from this gateway. */
export const gatewayMeta = (): Record<string, unknown> => ({
  [MCP_META.protocolVersion]: MCP_PROTOCOL_2026,
  [MCP_META.clientCapabilities]: {},
  [MCP_META.clientInfo]: { name: "infra-plane-gateway", version: "0.0.0" },
});

/** `message` with `_meta` entries merged into its params (the caller's own keys win). */
export const withMeta = (
  message: JsonRpcMessage,
  meta: Readonly<Record<string, unknown>>,
): JsonRpcMessage => {
  const params = isObject(message.params) ? message.params : {};
  const own = isObject(params._meta) ? params._meta : {};
  return { ...message, params: { ...params, _meta: { ...meta, ...own } } };
};

/** What a `server/discover` reply says: modern with the Tasks flag, or not a 2026 server. */
const readDiscover = (reply: JsonRpcMessage): { modern: boolean; tasks: boolean } => {
  const result = reply.result;
  if (reply.error !== undefined || !isObject(result)) return { modern: false, tasks: false };
  const versions = Array.isArray(result.supportedVersions) ? result.supportedVersions : [];
  const modern = versions.some((v) => typeof v === "string" && MCP_MODERN_VERSIONS.includes(v));
  const caps = isObject(result.capabilities) ? result.capabilities : {};
  const ext = isObject(caps.extensions) ? caps.extensions : {};
  return { modern, tasks: modern && MCP_TASKS_EXTENSION in ext };
};

/**
 * Probes an upstream with `server/discover`. A discover result naming a modern version is 2026; a
 * JSON-RPC error (method not found, a 2025-style refusal) or an adapter `error` is 2025. A server
 * that cannot be reached or does not answer in time throws: that says nothing about its era, so
 * nothing is cached from it.
 */
export const probeUpstreamEra = async (
  port: McpUpstreamPort,
  target: McpUpstreamTarget,
  now: Date,
  options: McpSendOptions = {},
): Promise<UpstreamEraInfo> => {
  const probe: JsonRpcMessage = withMeta(
    { jsonrpc: "2.0", id: "gateway-probe", method: "server/discover", params: {} },
    gatewayMeta(),
  );
  try {
    const res = await port.send(target, probe, options);
    const read =
      res.kind === "response" ? readDiscover(res.message) : { modern: false, tasks: false };
    return {
      era: read.modern ? "2026" : "2025",
      checkedAt: now.toISOString(),
      tasks: read.tasks,
    };
  } catch (err) {
    if (isMcpUpstreamError(err) && err.code === "error") {
      return { era: "2025", checkedAt: now.toISOString(), tasks: false };
    }
    throw err;
  }
};
