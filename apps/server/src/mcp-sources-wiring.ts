// MCP search/fetch sources (spec 071 D1, D3): each entry of IP_MCP_SOURCES_FILE becomes a context
// source from `@infra-plane/source-mcp`. The core sees only `ContextSourcePort` (ADR-0005).
// `IP_FAKE_SOURCE=true` adds an in-process fake notes server as a personal source named `notes`.
import type { ContextSourcePort } from "@infra-plane/core";
import { createMcpSource } from "@infra-plane/source-mcp";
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
