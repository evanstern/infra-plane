// Forge-history port (specs/070-ask-the-history, D1): the trail of change on a code forge, in
// neutral nouns. GitHub is the first adapter; Forgejo and others are later ones. Read-only.
// Adapters throw only PortError (a rate-limit reply is a `ForgeRateLimitedError`), and never put a
// credential in a message. Commit messages and pull request bodies are written by anyone with push
// or comment rights: the port returns them as data, and callers never treat them as instructions.
import { z } from "zod";
import { PortError } from "./errors.js";

/** Most changed paths a commit or pull request carries; the rest are dropped. */
export const FORGE_PATHS_MAX = 50;

/** A repository, as `owner/name`. */
export const forgeRepoSchema = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);

const pathsSchema = z
  .array(z.string().min(1))
  .max(FORGE_PATHS_MAX)
  .describe("Changed file paths, capped");

export const forgeCommitSchema = z.object({
  repo: forgeRepoSchema,
  sha: z.string().min(1),
  message: z.string(),
  committedAt: z.date(),
  /** The author's forge handle, or null when the commit has no linked account. */
  author: z.string().nullable(),
  paths: pathsSchema,
  url: z.string().nullable(),
});
export type ForgeCommit = z.infer<typeof forgeCommitSchema>;

export const forgePullRequestStateSchema = z.enum(["open", "merged", "closed"]);
export type ForgePullRequestState = z.infer<typeof forgePullRequestStateSchema>;

export const forgePullRequestSchema = z.object({
  repo: forgeRepoSchema,
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string(),
  state: forgePullRequestStateSchema,
  /** Empty in search results, which do not carry it; set by `getPullRequest`. */
  headSha: z.string(),
  mergeCommitSha: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  mergedAt: z.date().nullable(),
  author: z.string().nullable(),
  labels: z.array(z.string()),
  paths: pathsSchema,
  url: z.string().nullable(),
});
export type ForgePullRequest = z.infer<typeof forgePullRequestSchema>;

/**
 * Search results are summaries: a commit's or pull request's changed paths (and a pull request's
 * head sha) may be empty. `getCommit` and `getPullRequest` return the full record.
 */
export interface ForgeSearchOptions {
  /** Repositories to search, as `owner/name`. */
  readonly repos: readonly string[];
  /** Most results returned. */
  readonly limit: number;
}

export interface ForgeHistoryPort {
  /** Ranked by the forge's own relevance. */
  searchCommits(
    query: string,
    options: ForgeSearchOptions,
    deadline: Date,
  ): Promise<readonly ForgeCommit[]>;
  searchPullRequests(
    query: string,
    options: ForgeSearchOptions,
    deadline: Date,
  ): Promise<readonly ForgePullRequest[]>;
  /** Null when the commit does not exist. */
  getCommit(repo: string, sha: string, deadline: Date): Promise<ForgeCommit | null>;
  /** Null when the pull request does not exist. */
  getPullRequest(repo: string, number: number, deadline: Date): Promise<ForgePullRequest | null>;
}

/** The forge answered with a rate-limit reply. A PortError of code Unreachable: the read failed. */
export class ForgeRateLimitedError extends PortError {
  /** Seconds until the limit resets, when the forge says. */
  readonly retryAfterSec: number | null;

  constructor(message: string, retryAfterSec: number | null = null) {
    super("Unreachable", message);
    this.name = "ForgeRateLimitedError";
    this.retryAfterSec = retryAfterSec;
  }
}

export const isForgeRateLimited = (err: unknown): err is ForgeRateLimitedError =>
  err instanceof ForgeRateLimitedError;
