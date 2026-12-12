// MCP search/fetch sources (spec 071 D1, D3): each entry of IP_MCP_SOURCES_FILE becomes a context
// source from `@infra-plane/source-mcp`. The core sees only `ContextSourcePort` (ADR-0005).
// `IP_FAKE_SOURCE=true` adds an in-process fake notes server as a personal source named `notes`.
import type { SourceOutcome, SourceSettingsEntry } from "@infra-plane/contracts";
import type { ContextSourcePort } from "@infra-plane/core";
import { createMcpSource, type McpSourceStatus } from "@infra-plane/source-mcp";
import { createFakeMcpServer, DEMO_NOTES_SOURCE_NAME } from "@infra-plane/source-mcp/fake";
import type { McpSourceEntry } from "./config.js";

/** The real adapter for one configured entry. */
export const realMcpSource = (entry: McpSourceEntry): ContextSourcePort =>
  createMcpSource({
    name: entry.name,
    url: entry.url,
    token: entry.token,
    personal: entry.personal,
    ...(entry.maxResults !== undefined ? { maxResults: entry.maxResults } : {}),
    ...(entry.timeoutMs !== undefined ? { timeoutMs: entry.timeoutMs } : {}),
  });

/** The demo's personal notes: the fake server in process, marked personal. */
export const fakeNotesSource = (): ContextSourcePort => {
  const fake = createFakeMcpServer();
  return createMcpSource({
    name: DEMO_NOTES_SOURCE_NAME,
    personal: true,
    transport: () => fake.transport(),
  });
};

const hasStatus = (s: ContextSourcePort): s is ContextSourcePort & { status(): McpSourceStatus } =>
  typeof (s as { status?: unknown }).status === "function";

/**
 * Settings > Sources (spec 071 D8): the sources that report a last search outcome, which are the
 * MCP sources (configured and the demo's notes). No URL, token or entry text leaves here.
 */
export const sourceSettingsOf = (
  sources: readonly ContextSourcePort[],
): readonly SourceSettingsEntry[] =>
  sources.filter(hasStatus).map((s) => {
    const caps = s.capabilities();
    const last = s.status().lastSearch;
    const lastOutcome: SourceOutcome =
      last === null ? "never" : last.ok ? "ok" : last.timedOut ? "timed-out" : "failed";
    return {
      name: s.name,
      kind: caps.kind,
      personal: caps.personal === true,
      versionBasis: caps.versionBasis,
      lastOutcome,
      lastAt: last ? last.at.toISOString() : null,
    };
  });
