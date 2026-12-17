// The gateway's cache of each upstream's tool list (ADR-0070, spec 077 D5): 60 s, on an injected
// clock. It decides `tools/call` under the `readOnly` policy, so a tool whose `readOnlyHint`
// changes is refused within a minute. A relayed `tools/list` reply refreshes it for free.
import { TOOL_CACHE_TTL_MS } from "@infra-plane/contracts";
import type { UpstreamTool } from "./policy.js";

interface Entry {
  readonly at: number;
  /** Changes when the upstream's URL changes, so an edited server does not reuse old tools. */
  readonly key: string;
  readonly tools: readonly UpstreamTool[];
}

export interface ToolCache {
  /** The cached tools, or null when absent, stale or from another URL. */
  get(upstream: string, key: string): readonly UpstreamTool[] | null;
  set(upstream: string, key: string, tools: readonly UpstreamTool[]): void;
  delete(upstream: string): void;
}

export const createToolCache = (
  clock: () => Date,
  ttlMs: number = TOOL_CACHE_TTL_MS,
): ToolCache => {
  const entries = new Map<string, Entry>();
  return {
    get(upstream, key) {
      const e = entries.get(upstream);
      if (!e || e.key !== key) return null;
      if (clock().getTime() - e.at >= ttlMs) return null;
      return e.tools;
    },
    set(upstream, key, tools) {
      entries.set(upstream, { at: clock().getTime(), key, tools });
    },
    delete(upstream) {
      entries.delete(upstream);
    },
  };
};
