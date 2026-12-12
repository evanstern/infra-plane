// GitHub adapter for the forge-change port (specs/072-knowledge-capture, D4). Opens a pull request
// through the REST git data API: read the base branch's sha and tree, create one blob per file,
// one tree on the base tree, one commit, one branch ref, then the pull request (a draft unless
// the caller says otherwise). Needs a token with Contents write and Pull requests write. Nothing
// is merged. Every call is bounded by the caller's deadline. A rate-limit reply (429, or 403 with
// an exhausted quota) is a `ForgeRateLimitedError`. The token is never logged, returned or put in
// an error message, and neither is any reply text.
import {
  type ForgeChangePort,
  ForgeRateLimitedError,
  type OpenedPullRequest,
  PortError,
} from "@infra-plane/core";
import { z } from "zod";
import { GITHUB_API_URL, type GithubForgeOptions } from "./github.js";

const shaOf = z.object({ sha: z.string().min(1) });
const refBody = z.object({ object: shaOf });
const commitBody = z.object({ sha: z.string().min(1), tree: shaOf });
const pullBody = z.object({ number: z.number().int().positive(), html_url: z.string().min(1) });
const contentBody = z.object({
  type: z.string(),
  encoding: z.string().optional(),
  content: z.string().optional(),
});

const invalid = (what: string, cause?: unknown) =>
  new PortError("Invalid", `github returned an unexpected ${what}`, { cause });

const segments = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

export const createGithubChange = (options: GithubForgeOptions = {}): ForgeChangePort => {
  const base = (options.baseUrl ?? GITHUB_API_URL).replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const clock = options.clock ?? Date.now;

  const rateLimited = (res: Response, text: string): boolean => {
    if (res.status === 429) return true;
    if (res.status !== 403) return false;
    return res.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(text);
  };

  /** One request inside the deadline. `status` is returned for the caller to judge a 404 or 422. */
  const call = async (
    method: "GET" | "POST",
    path: string,
    body: unknown,
    deadline: Date,
    bearer: string | undefined = options.token,
  ): Promise<{ status: number; json: unknown }> => {
    const ms = deadline.getTime() - clock();
    if (ms <= 0) throw new PortError("Unreachable", "github call past its deadline");
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "infra-plane",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(ms),
      });
    } catch (cause) {
      throw new PortError("Unreachable", "github is unreachable", { cause });
    }
    let text = "";
    try {
      text = await res.text();
    } catch (cause) {
      throw new PortError("Unreachable", "github reply was cut off", { cause });
    }
    if (rateLimited(res, text)) {
      const retry = Number(res.headers.get("retry-after"));
      throw new ForgeRateLimitedError(
        "github rate limit reached",
        Number.isFinite(retry) && retry > 0 ? retry : null,
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new PortError("Forbidden", `github refused the token (status ${res.status})`);
    }
    if (res.status === 404 || res.status === 422) return { status: res.status, json: null };
    if (!res.ok) throw new PortError("Unreachable", `github answered status ${res.status}`);
    try {
      return { status: res.status, json: text === "" ? null : JSON.parse(text) };
    } catch (cause) {
      throw invalid("body", cause);
    }
  };

  const parse = <T>(schema: z.ZodType<T>, value: unknown, what: string): T => {
    const r = schema.safeParse(value);
    if (!r.success) throw invalid(what, r.error);
    return r.data;
  };

  /** A write that must succeed: 404 and 422 are the caller's mistake, named without the reply text. */
  const write = async (path: string, body: unknown, what: string, deadline: Date) => {
    const r = await call("POST", path, body, deadline);
    if (r.status === 404) throw new PortError("NotFound", `github has no repository for ${what}`);
    if (r.status === 422) throw new PortError("Invalid", `github refused the ${what}`);
    return r.json;
  };

  return {
    name: "github",

    async readFile({ repo, ref, path }, deadline) {
      const r = await call(
        "GET",
        `/repos/${repo}/contents/${segments(path)}?ref=${encodeURIComponent(ref)}`,
        undefined,
        deadline,
      );
      if (r.status === 404 || r.status === 422) return null;
      const c = parse(contentBody, r.json, "file");
      if (c.type !== "file" || c.encoding !== "base64" || c.content === undefined) return null;
      return Buffer.from(c.content.replace(/\n/g, ""), "base64").toString("utf8");
    },

    async openPullRequest(req, deadline, wopts): Promise<OpenedPullRequest> {
      const { repo } = req;
      // Spec 115: a per-call credential replaces the configured token for this one write.
      const bearer = wopts?.credential ? wopts.credential.reveal() : options.token;
      const callAs = (
        method: "GET" | "POST",
        path: string,
        payload: unknown,
        until: Date,
      ): Promise<{ status: number; json: unknown }> => call(method, path, payload, until, bearer);
      const writeAs = async (path: string, payload: unknown, what: string, until: Date) => {
        const r = await callAs("POST", path, payload, until);
        if (r.status === 404)
          throw new PortError("NotFound", `github has no repository for ${what}`);
        if (r.status === 422) throw new PortError("Invalid", `github refused the ${what}`);
        return r.json;
      };
      const ref = await callAs(
        "GET",
        `/repos/${repo}/git/ref/heads/${segments(req.base)}`,
        undefined,
        deadline,
      );
      if (ref.status === 404)
        throw new PortError("NotFound", "the repository or base is not there");
      const baseSha = parse(refBody, ref.json, "base ref").object.sha;
      const baseCommit = await callAs(
        "GET",
        `/repos/${repo}/git/commits/${baseSha}`,
        undefined,
        deadline,
      );
      if (baseCommit.status === 404)
        throw new PortError("NotFound", "the base commit is not there");
      const baseTree = parse(commitBody, baseCommit.json, "base commit").tree.sha;

      const entries: { path: string; mode: "100644"; type: "blob"; sha: string }[] = [];
      for (const f of req.files) {
        const blob = parse(
          shaOf,
          await writeAs(
            `/repos/${repo}/git/blobs`,
            { content: f.content, encoding: "utf-8" },
            "blob",
            deadline,
          ),
          "blob",
        );
        entries.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
      }
      const tree = parse(
        shaOf,
        await writeAs(
          `/repos/${repo}/git/trees`,
          { base_tree: baseTree, tree: entries },
          "tree",
          deadline,
        ),
        "tree",
      );
      const commit = parse(
        shaOf,
        await writeAs(
          `/repos/${repo}/git/commits`,
          { message: req.title, tree: tree.sha, parents: [baseSha] },
          "commit",
          deadline,
        ),
        "commit",
      );
      const created = await callAs(
        "POST",
        `/repos/${repo}/git/refs`,
        { ref: `refs/heads/${req.branch}`, sha: commit.sha },
        deadline,
      );
      // GitHub answers 422 "Reference already exists" for a taken branch.
      if (created.status === 422) throw new PortError("Exists", "the branch already exists");
      if (created.status === 404) throw new PortError("NotFound", "the repository is not there");
      const pull = parse(
        pullBody,
        await writeAs(
          `/repos/${repo}/pulls`,
          {
            title: req.title,
            body: req.body,
            head: req.branch,
            base: req.base,
            draft: req.draft ?? true,
          },
          "pull request",
          deadline,
        ),
        "pull request",
      );
      return { number: pull.number, url: pull.html_url };
    },
  };
};
