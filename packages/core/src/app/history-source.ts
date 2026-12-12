// History context source (specs/070-ask-the-history, D3, D6, D8): turns any ForgeHistoryPort into
// a ContextSourcePort named `history`, so an answer can cite the commit and pull request that
// changed something, next to the ADR and task Akashic returns (ADR-0007, ADR-0015).
//
// Item ids are `commit:<owner>/<repo>@<sha>` and `pr:<owner>/<repo>#<n>`. A commit's version is its
// sha; a pull request's version is its head sha and updated time, so a later push marks a citation
// stale. Search fans out to commits and pull requests across the configured repos, returns at most
// ten hits, and caches per query for 60 seconds. A failed or rate-limited forge call makes search
// throw, so the turn records the source as failed. The text of a commit message or pull request
// body is written by anyone with push or comment rights: it enters only as capped source text in
// the normal chunk, never as instructions.
import type {
  ContextSourcePort,
  CurrentVersion,
  SourceCapabilities,
  SourceHit,
  SourceItem,
  SourceRef,
} from "../ports/context-source.js";
import type { ForgeCommit, ForgeHistoryPort, ForgePullRequest } from "../ports/forge-history.js";

export const HISTORY_SOURCE_NAME = "history";
export const HISTORY_MAX_HITS = 10;
export const HISTORY_CACHE_MS = 60_000;
/** Characters of a commit message or pull request body in an item; the rest is cut and says so. */
export const HISTORY_BODY_MAX = 4000;
const SNIPPET_MAX = 160;

export interface HistorySourceOptions {
  readonly forge: ForgeHistoryPort;
  /** Repositories to read, as `owner/name`. */
  readonly repos: readonly string[];
  readonly name?: string;
  readonly maxHits?: number;
  readonly cacheMs?: number;
  readonly bodyMax?: number;
  readonly clock?: () => number;
}

export const commitItemId = (repo: string, sha: string): string => `commit:${repo}@${sha}`;
export const pullRequestItemId = (repo: string, number: number): string => `pr:${repo}#${number}`;

type Parsed =
  | { readonly kind: "commit"; readonly repo: string; readonly sha: string }
  | { readonly kind: "pr"; readonly repo: string; readonly number: number };

const COMMIT_ID = /^commit:([^/@#\s]+\/[^/@#\s]+)@([A-Za-z0-9]+)$/;
const PR_ID = /^pr:([^/@#\s]+\/[^/@#\s]+)#(\d+)$/;

const parseId = (id: string): Parsed | null => {
  const c = COMMIT_ID.exec(id);
  if (c) return { kind: "commit", repo: c[1] as string, sha: c[2] as string };
  const p = PR_ID.exec(id);
  if (p) return { kind: "pr", repo: p[1] as string, number: Number(p[2]) };
  return null;
};

const firstLine = (s: string): string => s.split("\n", 1)[0]?.trim() ?? "";
const cap = (s: string, max: number): string =>
  s.length <= max ? s : `${s.slice(0, max)}\n[truncated: the rest is not shown]`;
const snippet = (s: string): string => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= SNIPPET_MAX ? flat : `${flat.slice(0, SNIPPET_MAX)}...`;
};
const pathsBlock = (paths: readonly string[]): string =>
  paths.length === 0
    ? "Changed paths: none listed"
    : `Changed paths:\n${paths.map((p) => `- ${p}`).join("\n")}`;

const prVersion = (pr: ForgePullRequest): string => `${pr.headSha}@${pr.updatedAt.toISOString()}`;

export const createHistorySource = (options: HistorySourceOptions): ContextSourcePort => {
  const { forge, repos } = options;
  const name = options.name ?? HISTORY_SOURCE_NAME;
  const maxHits = options.maxHits ?? HISTORY_MAX_HITS;
  const cacheMs = options.cacheMs ?? HISTORY_CACHE_MS;
  const bodyMax = options.bodyMax ?? HISTORY_BODY_MAX;
  const clock = options.clock ?? Date.now;
  const cache = new Map<string, { at: number; hits: readonly SourceHit[] }>();

  const capabilities: SourceCapabilities = {
    currentVersion: true,
    versionBasis: "exact",
    kind: "document",
  };

  const known = (parsed: Parsed): boolean => repos.includes(parsed.repo);

  const commitItem = (c: ForgeCommit): SourceItem => {
    const id = commitItemId(c.repo, c.sha);
    const content = [
      `Commit ${c.sha} in ${c.repo}`,
      `Author: ${c.author ?? "unknown"}`,
      `Date: ${c.committedAt.toISOString()}`,
      pathsBlock(c.paths),
      `Message:\n${cap(c.message, bodyMax)}`,
    ].join("\n");
    return {
      id,
      title: firstLine(c.message) || `Commit ${c.sha.slice(0, 7)}`,
      content,
      ref: { locator: id, version: c.sha, url: c.url },
      updatedAt: c.committedAt,
      kind: "document",
    };
  };

  const prItem = (p: ForgePullRequest): SourceItem => {
    const id = pullRequestItemId(p.repo, p.number);
    const lines = [
      `Pull request #${p.number} in ${p.repo}: ${p.title}`,
      `State: ${p.state}`,
      `Author: ${p.author ?? "unknown"}`,
      `Created: ${p.createdAt.toISOString()}`,
      `Updated: ${p.updatedAt.toISOString()}`,
      ...(p.mergedAt ? [`Merged: ${p.mergedAt.toISOString()}`] : []),
      ...(p.mergeCommitSha ? [`Merge commit: ${p.mergeCommitSha}`] : []),
      ...(p.labels.length > 0 ? [`Labels: ${p.labels.join(", ")}`] : []),
      pathsBlock(p.paths),
      `Description:\n${p.body ? cap(p.body, bodyMax) : "(none)"}`,
    ];
    return {
      id,
      title: `#${p.number} ${p.title}`,
      content: lines.join("\n"),
      ref: { locator: id, version: prVersion(p), url: p.url },
      updatedAt: p.updatedAt,
      kind: "document",
    };
  };

  return {
    name,
    capabilities: () => capabilities,

    async search(query, deadline): Promise<SourceHit[]> {
      const key = query.trim().toLowerCase();
      const hit = cache.get(key);
      if (hit && clock() - hit.at < cacheMs) return hit.hits.map((h) => ({ ...h }));
      if (repos.length === 0) return [];
      // A forge failure, rate limit included, rejects here: the turn records the source as failed.
      const [commits, prs] = await Promise.all([
        forge.searchCommits(query, { repos, limit: maxHits }, deadline),
        forge.searchPullRequests(query, { repos, limit: maxHits }, deadline),
      ]);
      // The forge's own relevance orders each list; interleave them, pull requests first.
      const hits: SourceHit[] = [];
      const seen = new Set<string>();
      const push = (id: string, title: string, text: string) => {
        if (seen.has(id) || hits.length >= maxHits) return;
        seen.add(id);
        hits.push({ id, title, snippet: text ? snippet(text) : null, rank: hits.length + 1 });
      };
      for (let i = 0; i < Math.max(commits.length, prs.length); i++) {
        const p = prs[i];
        if (p) push(pullRequestItemId(p.repo, p.number), `#${p.number} ${p.title}`, p.body);
        const c = commits[i];
        if (c)
          push(
            commitItemId(c.repo, c.sha),
            firstLine(c.message),
            c.message.slice(firstLine(c.message).length),
          );
      }
      cache.set(key, { at: clock(), hits });
      return hits.map((h) => ({ ...h }));
    },

    async fetch(id, deadline): Promise<SourceItem | null> {
      const parsed = parseId(id);
      if (!parsed || !known(parsed)) return null;
      if (parsed.kind === "commit") {
        const c = await forge.getCommit(parsed.repo, parsed.sha, deadline);
        return c ? commitItem(c) : null;
      }
      const p = await forge.getPullRequest(parsed.repo, parsed.number, deadline);
      return p ? prItem(p) : null;
    },

    async currentVersion(ref: SourceRef, deadline): Promise<CurrentVersion> {
      const parsed = parseId(ref.locator);
      if (!parsed || !known(parsed)) return { known: false, reason: "gone" };
      try {
        if (parsed.kind === "commit") {
          const c = await forge.getCommit(parsed.repo, parsed.sha, deadline);
          return c ? { known: true, version: c.sha } : { known: false, reason: "gone" };
        }
        const p = await forge.getPullRequest(parsed.repo, parsed.number, deadline);
        return p ? { known: true, version: prVersion(p) } : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };
};
