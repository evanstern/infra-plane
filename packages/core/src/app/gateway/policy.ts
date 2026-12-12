// Tool policy of one upstream (ADR-0070, spec 077 D5). Upstream tools carry no effect class, so the
// gateway gates on what it can see: the `readOnlyHint` of a tool's `tools/list` entry and the
// operator's `allowTools`. Pure functions; the 60 s cache of tool lists is in `tool-cache.ts`.
import type { CheckedTool, ToolPolicy } from "@infra-plane/contracts";
import type { JsonRpcMessage } from "../../ports/mcp-upstream.js";

/** One tool as the upstream's `tools/list` reported it. `raw` is relayed unchanged. */
export interface UpstreamTool {
  readonly name: string;
  readonly description: string | null;
  readonly readOnlyHint: boolean | null;
  readonly annotations: Readonly<Record<string, unknown>>;
  readonly raw: unknown;
}

export interface ToolDecision {
  readonly allowed: boolean;
  readonly reason: CheckedTool["reason"];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Reads one entry of a `tools/list` result; null when it has no name. */
export const parseUpstreamTool = (raw: unknown): UpstreamTool | null => {
  if (!isObject(raw) || typeof raw.name !== "string" || raw.name === "") return null;
  const annotations = isObject(raw.annotations) ? raw.annotations : {};
  return {
    name: raw.name,
    description: typeof raw.description === "string" ? raw.description : null,
    readOnlyHint: typeof annotations.readOnlyHint === "boolean" ? annotations.readOnlyHint : null,
    annotations,
    raw,
  };
};

/** The tools of one `tools/list` reply, and its `nextCursor` (null on the last page). */
export const toolsOfReply = (
  message: JsonRpcMessage,
): { tools: UpstreamTool[]; nextCursor: string | null } | null => {
  const result = message.result;
  if (!isObject(result) || !Array.isArray(result.tools)) return null;
  const tools = result.tools.map(parseUpstreamTool).filter((t): t is UpstreamTool => t !== null);
  const next =
    typeof result.nextCursor === "string" && result.nextCursor !== "" ? result.nextCursor : null;
  return { tools, nextCursor: next };
};

/** Whether a tool may be called. `tool` is undefined when the upstream does not list the name. */
export const toolDecision = (
  policy: ToolPolicy,
  allowTools: readonly string[],
  name: string,
  tool: UpstreamTool | undefined,
): ToolDecision => {
  if (allowTools.includes(name)) return { allowed: true, reason: "allow-list" };
  switch (policy) {
    case "all":
      return { allowed: true, reason: "all" };
    case "allowList":
      return { allowed: false, reason: "not-in-allow-list" };
    case "readOnly":
      return tool?.readOnlyHint === true
        ? { allowed: true, reason: "read-only" }
        : { allowed: false, reason: "not-read-only" };
  }
};

/** True when the policy needs the upstream's tool list to decide (only `readOnly` does). */
export const policyNeedsTools = (policy: ToolPolicy, allowTools: readonly string[], name: string) =>
  policy === "readOnly" && !allowTools.includes(name);

/** A `tools/list` reply with the tools the policy forbids removed; other fields are kept. */
export const filterToolsReply = (
  message: JsonRpcMessage,
  policy: ToolPolicy,
  allowTools: readonly string[],
): JsonRpcMessage => {
  const result = message.result;
  if (!isObject(result) || !Array.isArray(result.tools)) return message;
  const kept = result.tools.filter((raw) => {
    const tool = parseUpstreamTool(raw);
    return tool !== null && toolDecision(policy, allowTools, tool.name, tool).allowed;
  });
  return { ...message, result: { ...result, tools: kept } };
};
