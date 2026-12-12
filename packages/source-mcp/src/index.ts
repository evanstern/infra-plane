// Generic MCP context source (spec 071 D1-D2, D6, D7): any MCP server that serves the common
// `search(query)` / `fetch(id)` convention becomes a ContextSourcePort, configured as data.
//
//   search(query) -> text JSON { results: [{ id, title, url }] }
//   fetch(id)     -> text JSON { id, title, text, url, metadata }
//
// Nothing is copied into durable storage (ADR-0007, ADR-0015). A fetched item's version is
// `metadata.updated_at` when the server gives one, else a SHA-256 of the full text, so the version
// basis is `as-indexed`. The text enters only as capped source text (D7). A tool error reply, bad
// JSON or a reply of the wrong shape is a source failure, never an empty result.
import { createHash } from "node:crypto";
import {
  type ContextSourcePort,
  type CurrentVersion,
  PortError,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
} from "@infra-plane/core";
import type { Transport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { createMcpClient, ToolFailure } from "./client.js";

export { createMcpClient, type McpClient, type McpClientOptions, ToolFailure } from "./client.js";

export const MCP_DEFAULT_MAX_RESULTS = 10;
export const MCP_DEFAULT_MAX_TEXT = 8000;

/**
 * How a source finds hits. Only `engine` exists: the server's own `search` does the work (D6).
 * A pointer-index strategy can be added per source later without a port change.
 */
export type McpSearchStrategy = "engine";

export interface McpSourceOptions {
  /** Stable name from configuration, shown to the operator. */
  readonly name: string;
  /** MCP endpoint, for example `https://notes.example.internal/mcp`. Unused when `transport` is set. */
  readonly url?: string;
  /** Static bearer token. Never logged or returned. */
  readonly token?: string | undefined;
  /** True for a source of the operator's own material: searched only on opt-in (D4). */
  readonly personal?: boolean;
  /** Hits kept from one search. Default 10. */
  readonly maxResults?: number;
  /** Characters of fetched text kept; the rest is cut. Default 8000. */
  readonly maxTextChars?: number;
  /** Own bound on one call, in ms; the caller's deadline still applies when it is sooner. */
  readonly timeoutMs?: number;
  readonly searchStrategy?: McpSearchStrategy;
  /** Test seam: builds the transport instead of Streamable HTTP. */
  readonly transport?: () => Transport;
  readonly clock?: () => number;
}

/** Outcome of the last search, for Settings > Sources (D8). */
export interface McpSourceStatus {
  /** Null before the first search. */
  readonly lastSearch: {
    readonly ok: boolean;
    /** True when the search failed by passing its deadline rather than by an error reply. */
    readonly timedOut: boolean;
    readonly at: Date;
  } | null;
}

/** The adapter's concrete type: the core port plus the last search outcome (not part of the port). */
export type McpSource = ContextSourcePort & { status(): McpSourceStatus };

const searchReply = z.object({
  results: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().nullish(),
      url: z.string().nullish(),
    }),
  ),
});

const fetchReply = z.object({
  id: z.string().nullish(),
  title: z.string().nullish(),
  text: z.string(),
  url: z.string().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

/** A tool error that means "no such document" rather than "the server is broken". */
const NOT_FOUND = /not[\s_-]*found|no such|does not exist|unknown (id|document)/i;

/** The client words a missed deadline this way (see client.ts). */
const DEADLINE_MESSAGE = /passed its deadline/;

const webUrl = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    // Userinfo, query and fragment never reach a stored citation URL.
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return null;
  }
};

export const createMcpSource = (options: McpSourceOptions): McpSource => {
  const { name } = options;
  const clock = options.clock ?? Date.now;
  const maxResults = options.maxResults ?? MCP_DEFAULT_MAX_RESULTS;
  const maxText = options.maxTextChars ?? MCP_DEFAULT_MAX_TEXT;
  const strategy: McpSearchStrategy = options.searchStrategy ?? "engine";
  const bound = (deadline: Date): Date =>
    options.timeoutMs === undefined
      ? deadline
      : new Date(Math.min(deadline.getTime(), clock() + options.timeoutMs));
  const locatorPrefix = `mcp:${name}/`;
  const client = createMcpClient({
    label: name,
    ...(options.url ? { url: options.url } : {}),
    token: options.token,
    ...(options.transport ? { transport: options.transport } : {}),
    clock,
  });
  const capabilities: SourceCapabilities = {
    currentVersion: true,
    versionBasis: "as-indexed",
    kind: "document",
    ...(options.personal ? { personal: true } : {}),
  };
  let lastSearch: McpSourceStatus["lastSearch"] = null;

  /** Calls a tool and decodes its text as JSON; a tool error is left for the caller. */
  const callJson = async (
    tool: string,
    args: Record<string, unknown>,
    deadline: Date,
  ): Promise<unknown> => {
    const text = await client.callText(tool, args, bound(deadline));
    try {
      return JSON.parse(text) as unknown;
    } catch (err) {
      throw new PortError("Invalid", `${name} ${tool} returned malformed JSON`, { cause: err });
    }
  };

  const invalid = (tool: string, cause?: unknown): PortError =>
    new PortError("Invalid", `${name} ${tool} reply has the wrong shape`, { cause });

  const searchHits = async (query: string, deadline: Date): Promise<SourceHit[]> => {
    // `strategy` is the seam for a per-source pointer index (D6); only the engine's own search runs.
    if (strategy !== "engine") throw new PortError("Invalid", `${name}: unknown search strategy`);
    let raw: unknown;
    try {
      raw = await callJson("search", { query }, deadline);
    } catch (err) {
      if (err instanceof ToolFailure) throw new PortError("Invalid", `${name} search failed`);
      throw err;
    }
    const parsed = searchReply.safeParse(raw);
    if (!parsed.success) throw invalid("search", parsed.error);
    // Rank is the position in the list, not the engine's score: fusion uses ranks only.
    return parsed.data.results.slice(0, maxResults).map((r, i) => ({
      id: r.id,
      title: r.title?.trim() ? r.title : r.id,
      snippet: null,
      rank: i + 1,
    }));
  };

  /** null when the server says the document does not exist. */
  const getItem = async (id: string, deadline: Date): Promise<SourceItem | null> => {
    let raw: unknown;
    try {
      raw = await callJson("fetch", { id }, deadline);
    } catch (err) {
      if (err instanceof ToolFailure) {
        if (NOT_FOUND.test(err.message)) return null;
        throw new PortError("Invalid", `${name} fetch failed`);
      }
      throw err;
    }
    if (raw === null) return null;
    const parsed = fetchReply.safeParse(raw);
    if (!parsed.success) throw invalid("fetch", parsed.error);
    const { text, title, url, metadata } = parsed.data;
    const updated = typeof metadata?.updated_at === "string" ? metadata.updated_at.trim() : "";
    const updatedAt = updated !== "" ? new Date(updated) : null;
    const version =
      updated !== "" ? updated : `sha256:${createHash("sha256").update(text).digest("hex")}`;
    return {
      id,
      title: title?.trim() ? title : id,
      content: text.length > maxText ? text.slice(0, maxText) : text,
      ref: { locator: `${locatorPrefix}${id}`, version, url: webUrl(url) },
      updatedAt: updatedAt && !Number.isNaN(updatedAt.getTime()) ? updatedAt : new Date(clock()),
      kind: "document",
    };
  };

  return {
    name,
    capabilities: () => capabilities,

    async search(query, deadline): Promise<SourceHit[]> {
      try {
        const hits = await searchHits(query, deadline);
        lastSearch = { ok: true, timedOut: false, at: new Date(clock()) };
        return hits;
      } catch (err) {
        lastSearch = {
          ok: false,
          timedOut: err instanceof PortError && DEADLINE_MESSAGE.test(err.message),
          at: new Date(clock()),
        };
        throw err;
      }
    },

    fetch: (id, deadline) => getItem(id, deadline),

    async currentVersion(ref: SourceRef, deadline): Promise<CurrentVersion> {
      if (!ref.locator.startsWith(locatorPrefix)) return { known: false, reason: "unreachable" };
      try {
        const item = await getItem(ref.locator.slice(locatorPrefix.length), deadline);
        return item ? { known: true, version: item.ref.version } : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },

    status: () => ({ lastSearch }),
  };
};
