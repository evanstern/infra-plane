// Akashic context source (research R2, ADR-0015): an MCP client over Streamable HTTP with a
// static bearer token. It maps `search_knowledge`, `get_knowledge` and `list_repos` onto the
// context-source port. It copies nothing into durable storage; the only state it keeps is a
// small in-process locator-to-id index used to answer `currentVersion`.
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
import { createAkashicClient, ToolFailure } from "./client.js";

export {
  type AkashicClient,
  type AkashicClientOptions,
  createAkashicClient,
  ToolFailure,
} from "./client.js";

export interface AkashicSourceOptions {
  /** Stable name shown to the operator. Default "akashic". */
  readonly name?: string;
  /** MCP endpoint, for example `https://akashic.example.internal/mcp`. Unused when `transport` is set. */
  readonly url?: string;
  /** Static bearer token. Never logged or returned. */
  readonly token?: string | undefined;
  /** Test seam: builds the transport instead of Streamable HTTP. */
  readonly transport?: () => Transport;
  /** Results requested from `search_knowledge`. Default 10. */
  readonly topK?: number;
  readonly clock?: () => number;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "as-indexed",
  kind: "document",
};

interface RepoInfo {
  readonly url: string | null;
}

interface Entry {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly ref: SourceRef;
  readonly updatedAt: Date;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A repository URL that can host web links. Only protocol, host (with port) and path are kept:
 * userinfo, query and fragment never reach a stored citation URL. SSH, unparsable and other
 * forms give no link.
 */
const webBase = (raw: string | null): string | null => {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const path = u.pathname.replace(/\.git$/i, "").replace(/\/+$/, "");
  return `${u.protocol}//${u.host}${path}`;
};

/** The entry id without a trailing `#...` fragment such as `#page=2`. */
const stripFragment = (s: string): string => s.split("#")[0] ?? s;
/** The `#...` fragment of an id or locator, or "". */
const fragmentOf = (s: string): string => {
  const i = s.indexOf("#");
  return i < 0 ? "" : s.slice(i);
};

const LOCATOR_INDEX_MAX = 5000;
const REPO_TTL_MS = 5 * 60_000;
const REPO_FAIL_TTL_MS = 30_000;
const LIST_REPOS_MS = 2_000;

/** The adapter's concrete type: the core port plus a readiness probe (not part of the port). */
export type AkashicSource = ContextSourcePort & {
  /** Calls `list_repos`. Resolves when Akashic answers; throws a `PortError` otherwise. */
  probe(deadline: Date): Promise<void>;
};

export const createAkashicSource = (options: AkashicSourceOptions): AkashicSource => {
  const clock = options.clock ?? Date.now;
  const topK = options.topK ?? 10;
  const akashic = createAkashicClient({
    ...(options.url ? { url: options.url } : {}),
    token: options.token,
    ...(options.transport ? { transport: options.transport } : {}),
    clock,
  });
  const call = (name: string, args: Record<string, unknown>, deadline: Date) =>
    akashic.call(name, args, deadline);
  let repos: { at: number; ttl: number; byName: Map<string, RepoInfo> } | null = null;
  let reposLoading: Promise<Map<string, RepoInfo>> | null = null;
  const locatorIds = new Map<string, string>();

  /** Never rejects: `list_repos` has its own short deadline, and a failure is cached briefly. */
  const repoUrls = (deadline: Date): Promise<Map<string, RepoInfo>> => {
    if (repos && clock() - repos.at < repos.ttl) return Promise.resolve(repos.byName);
    reposLoading ??= (async () => {
      const own = new Date(Math.min(deadline.getTime(), clock() + LIST_REPOS_MS));
      const byName = new Map<string, RepoInfo>();
      try {
        const raw = await call("list_repos", {}, own);
        const list = Array.isArray(raw) ? raw : isRecord(raw) ? raw.repos : null;
        if (Array.isArray(list)) {
          for (const r of list) {
            if (isRecord(r) && str(r.name)) byName.set(str(r.name) as string, { url: str(r.url) });
          }
        }
        repos = { at: clock(), ttl: REPO_TTL_MS, byName };
      } catch {
        // Links are a nicety: without them the item still carries its locator and version.
        repos = { at: clock(), ttl: REPO_FAIL_TTL_MS, byName };
      }
      return byName;
    })().finally(() => {
      reposLoading = null;
    });
    return reposLoading;
  };

  const toEntry = async (id: string, raw: unknown, deadline: Date): Promise<Entry> => {
    if (!isRecord(raw))
      throw new PortError("Invalid", "akashic get_knowledge returned a non-object");
    const body = typeof raw.body === "string" ? raw.body : null;
    const updated = str(raw.updated_at);
    if (body === null || updated === null) {
      throw new PortError("Invalid", "akashic entry lacks a body or an update time");
    }
    const updatedAt = new Date(updated);
    if (Number.isNaN(updatedAt.getTime())) {
      throw new PortError("Invalid", "akashic entry has an unreadable update time");
    }
    const scope = str(raw.scope);
    const ref = str(raw.ref);
    const attrs = isRecord(raw.attributes) ? raw.attributes : {};
    const sha = str(attrs.last_commit_sha);
    const title = str(raw.title) ?? ref ?? id;

    if (scope?.startsWith("repo:") && ref) {
      const repo = scope.slice("repo:".length);
      const file = str(attrs.file);
      const line = num(attrs.line);
      const endLine = num(attrs.end_line) ?? line;
      const path = file ?? ref.split("#")[0] ?? ref;
      const lines = file && line !== null ? `#L${line}-L${endLine}` : "";
      const locator =
        file && line !== null ? `repo:${repo}/${path}${lines}` : `repo:${repo}/${ref}`;
      const base = sha ? webBase((await repoUrls(deadline)).get(repo)?.url ?? null) : null;
      const url = base && sha ? `${base}/blob/${sha}/${path}${lines}` : null;
      return {
        id,
        title,
        content: body,
        ref: { locator, version: sha ?? updated, url },
        updatedAt,
      };
    }
    return {
      id,
      title,
      content: body,
      ref: { locator: `akashic:${id}`, version: updated, url: null },
      updatedAt,
    };
  };

  const remember = (locator: string, id: string) => {
    locatorIds.delete(locator);
    locatorIds.set(locator, id);
    if (locatorIds.size > LOCATOR_INDEX_MAX) {
      const oldest = locatorIds.keys().next().value;
      if (oldest !== undefined) locatorIds.delete(oldest);
    }
  };

  /** null when the entry no longer exists. */
  const getEntry = async (id: string, deadline: Date): Promise<Entry | null> => {
    let raw: unknown;
    try {
      raw = await call("get_knowledge", { id }, deadline);
    } catch (err) {
      if (err instanceof ToolFailure) {
        if (/not found/i.test(err.message)) return null;
        throw new PortError("Invalid", "akashic get_knowledge failed");
      }
      throw err;
    }
    const entry = await toEntry(id, raw, deadline);
    remember(entry.ref.locator, id);
    return entry;
  };

  return {
    name: options.name ?? "akashic",
    capabilities: () => CAPABILITIES,

    async probe(deadline): Promise<void> {
      try {
        await call("list_repos", {}, deadline);
      } catch (err) {
        if (err instanceof ToolFailure) throw new PortError("Invalid", "akashic list_repos failed");
        throw err;
      }
    },

    async search(query, deadline): Promise<SourceHit[]> {
      let raw: unknown;
      try {
        raw = await call("search_knowledge", { query, top_k: topK, source: "all" }, deadline);
      } catch (err) {
        if (err instanceof ToolFailure) throw new PortError("Invalid", "akashic search failed");
        throw err;
      }
      const matches = isRecord(raw) ? raw.matches : null;
      if (!Array.isArray(matches)) {
        throw new PortError("Invalid", "akashic search_knowledge returned no matches list");
      }
      const hits: Omit<SourceHit, "rank">[] = [];
      for (const m of matches) {
        if (!isRecord(m) || !str(m.id)) continue;
        const entryId = str(m.id) as string;
        const locator = str(m.locator);
        const page = num(m.page);
        const heading = str(m.heading);
        // A passage hit carries its fragment in the id so that `fetch` yields a per-page citation.
        const fragment = locator?.startsWith("akashic:") ? fragmentOf(locator) : "";
        hits.push({
          id: `${entryId}${fragment}`,
          title: str(m.title) ?? entryId,
          snippet: str(m.snippet),
          ...(locator ? { locator } : {}),
          ...(page !== null ? { page } : {}),
          ...(heading ? { heading } : {}),
        });
      }
      // Rank is the position in the list, not the engine's score: fusion uses ranks only (FR-017).
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id, deadline): Promise<SourceItem | null> {
      const entryId = stripFragment(id);
      const fragment = fragmentOf(id);
      const e = await getEntry(entryId, deadline);
      if (!e) return null;
      // The page locator only applies to curated/document entries, not to repo code entries.
      const passage = fragment !== "" && e.ref.locator === `akashic:${entryId}`;
      const page = /^#page=(\d+)$/.exec(fragment)?.[1];
      const ref = passage ? { ...e.ref, locator: `akashic:${entryId}${fragment}` } : e.ref;
      if (passage) remember(ref.locator, entryId);
      return {
        id: passage ? id : e.id,
        title: passage && page ? `${e.title} (p. ${page})` : e.title,
        content: e.content,
        ref,
        updatedAt: e.updatedAt,
        kind: "document",
      };
    },

    async currentVersion(ref: SourceRef, deadline): Promise<CurrentVersion> {
      try {
        let id: string | undefined = ref.locator.startsWith("akashic:")
          ? stripFragment(ref.locator.slice("akashic:".length))
          : locatorIds.get(ref.locator);
        if (!id) id = await findIdByLocator(ref.locator, deadline);
        if (!id) return { known: false, reason: "unreachable" };
        const e = await getEntry(id, deadline);
        return e ? { known: true, version: e.ref.version } : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };

  /** A ref from an earlier process has no id in the index: look it up from its path. */
  async function findIdByLocator(locator: string, deadline: Date): Promise<string | undefined> {
    const m = /^repo:[^/]+\/(.+?)(?:#L\d+-L\d+)?$/.exec(locator);
    if (!m) return undefined;
    const raw = await call(
      "search_knowledge",
      { query: m[1], top_k: 10, source: "indexed" },
      deadline,
    );
    const matches = isRecord(raw) && Array.isArray(raw.matches) ? raw.matches : [];
    for (const match of matches.slice(0, 5)) {
      const id = isRecord(match) ? str(match.id) : null;
      if (!id) continue;
      const e = await getEntry(id, deadline);
      if (e?.ref.locator === locator) return id;
    }
    return undefined;
  }
};
