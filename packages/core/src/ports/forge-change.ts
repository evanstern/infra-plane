// Forge-change port (specs/072-knowledge-capture, D4): the write side of a code forge, in neutral
// nouns. It opens one pull request carrying whole files, and reads a file to draft against and to
// diff. GitHub is the first adapter. The review on the forge is the real gate: a pull request is
// a draft unless the caller says otherwise, and nothing here merges. Adapters throw only PortError
// (a rate-limit reply is a `ForgeRateLimitedError`) and never put a credential in a message.
import { z } from "zod";
import type { IssuedCredential } from "./credential-broker.js";
import { forgeRepoSchema } from "./forge-history.js";

export const CHANGE_FILES_MAX = 20;
export const CHANGE_FILE_BYTES_MAX = 200_000;

/** A repository-relative path: no leading slash, no `..`, no empty segment. */
export const forgePathSchema = z
  .string()
  .min(1)
  .max(500)
  .refine(
    (p) => !p.startsWith("/") && p.split("/").every((s) => s !== "" && s !== "." && s !== ".."),
    "a repository-relative path",
  );

export const forgeChangeFileSchema = z.object({
  path: forgePathSchema,
  /** The whole new content of the file, UTF-8. */
  content: z.string().max(CHANGE_FILE_BYTES_MAX),
});
export type ForgeChangeFile = z.infer<typeof forgeChangeFileSchema>;

export const openPullRequestRequestSchema = z.object({
  repo: forgeRepoSchema,
  /** The branch the change targets. */
  base: z.string().min(1).max(200),
  /** The new branch the change is committed on. */
  branch: z.string().min(1).max(200),
  title: z.string().min(1).max(256),
  body: z.string().max(60_000),
  files: z.array(forgeChangeFileSchema).min(1).max(CHANGE_FILES_MAX),
  /** Default true. */
  draft: z.boolean().optional(),
});
export type OpenPullRequestRequest = z.infer<typeof openPullRequestRequestSchema>;

export interface OpenedPullRequest {
  readonly number: number;
  readonly url: string;
}

export interface ForgeFileRequest {
  readonly repo: string;
  /** A branch, tag or sha. */
  readonly ref: string;
  readonly path: string;
}

/**
 * Spec 115: a short-lived credential for this one write. When present the adapter authenticates
 * the call with it instead of its configured token; when absent it behaves as before.
 */
export interface ForgeWriteOptions {
  readonly credential?: IssuedCredential;
}

export interface ForgeChangePort {
  readonly name: string;
  /**
   * Commits `files` on a new `branch` cut from `base`, and opens a pull request for it (a draft
   * unless `draft` is false). Throws Exists when the branch is taken, NotFound when the repository
   * or base is not there, Forbidden when the token cannot write.
   */
  openPullRequest(
    req: OpenPullRequestRequest,
    deadline: Date,
    opts?: ForgeWriteOptions,
  ): Promise<OpenedPullRequest>;
  /** The file's text at `ref`, or null when the repository has no such file there. */
  readFile(req: ForgeFileRequest, deadline: Date): Promise<string | null>;
}
