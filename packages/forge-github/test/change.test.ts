// Contract tests for the GitHub change side over recorded replies (spec 072 D4). No network.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ForgeRateLimitedError, PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createGithubChange } from "../src/index.js";

const fixture = (name: string): string =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", name), "utf8");
const soon = () => new Date(Date.now() + 2000);

interface Seen {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}
type Route = { status?: number; body: string; headers?: Record<string, string> };

/** Serves recorded replies by `METHOD path-prefix`, longest prefix first; records each request. */
const replay = (routes: Record<string, Route>) => {
  const seen: Seen[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input).replace("https://api.github.example.internal", "");
    const method = init?.method ?? "GET";
    seen.push({
      method,
      path,
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    const key = Object.keys(routes)
      .filter((k) => `${method} ${path}`.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    const r = key ? routes[key] : undefined;
    if (!r) return new Response("{}", { status: 404 });
    return new Response(r.body, { status: r.status ?? 200, headers: r.headers ?? {} });
  }) as typeof fetch;
  return { seen, fakeFetch };
};

const happy: Record<string, Route> = {
  "GET /repos/example/infra/git/ref/heads/main": { body: fixture("change-base-ref.json") },
  "GET /repos/example/infra/git/commits/aa11": { body: fixture("change-base-commit.json") },
  "POST /repos/example/infra/git/blobs": { status: 201, body: fixture("change-blob.json") },
  "POST /repos/example/infra/git/trees": { status: 201, body: fixture("change-tree.json") },
  "POST /repos/example/infra/git/commits": { status: 201, body: fixture("change-commit.json") },
  "POST /repos/example/infra/git/refs": { status: 201, body: fixture("change-ref-created.json") },
  "POST /repos/example/infra/pulls": { status: 201, body: fixture("change-pull-created.json") },
};

const make = (routes: Record<string, Route>, token?: string) => {
  const r = replay(routes);
  const change = createGithubChange({
    baseUrl: "https://api.github.example.internal/",
    token,
    fetch: r.fakeFetch,
  });
  return { change, seen: r.seen };
};

const request = {
  repo: "example/infra",
  base: "main",
  branch: "infra-plane/runbook-example",
  title: "Update the example runbook",
  body: "From conversation `urn:infra-plane:conversation:example`.",
  files: [{ path: "docs/runbooks/example.md", content: "Foo runbook\n\n1. Restart the relay.\n" }],
};

describe("github change side over recorded replies", () => {
  it("opens a draft pull request through blob, tree, commit, ref and pulls, in that order", async () => {
    const { change, seen } = make(happy, "tok-1");
    const opened = await change.openPullRequest(request, soon());
    expect(opened).toEqual({
      number: 42,
      url: "https://github.example.internal/example/infra/pull/42",
    });
    expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      "GET /repos/example/infra/git/ref/heads/main",
      "GET /repos/example/infra/git/commits/aa11bb22cc33dd44ee55ff66aa77bb88cc99dd00",
      "POST /repos/example/infra/git/blobs",
      "POST /repos/example/infra/git/trees",
      "POST /repos/example/infra/git/commits",
      "POST /repos/example/infra/git/refs",
      "POST /repos/example/infra/pulls",
    ]);
    expect(seen[2]?.body).toEqual({ content: request.files[0]?.content, encoding: "utf-8" });
    expect(seen[3]?.body).toEqual({
      base_tree: "1111111111111111111111111111111111111111",
      tree: [
        {
          path: "docs/runbooks/example.md",
          mode: "100644",
          type: "blob",
          sha: "2222222222222222222222222222222222222222",
        },
      ],
    });
    expect(seen[4]?.body).toEqual({
      message: "Update the example runbook",
      tree: "3333333333333333333333333333333333333333",
      parents: ["aa11bb22cc33dd44ee55ff66aa77bb88cc99dd00"],
    });
    expect(seen[5]?.body).toEqual({
      ref: "refs/heads/infra-plane/runbook-example",
      sha: "4444444444444444444444444444444444444444",
    });
    expect(seen[6]?.body).toMatchObject({
      head: "infra-plane/runbook-example",
      base: "main",
      draft: true,
    });
    for (const s of seen) expect(s.headers.Authorization).toBe("Bearer tok-1");
  });

  it("makes one blob per file, and a ready pull request only when asked", async () => {
    const { change, seen } = make(happy);
    await change.openPullRequest(
      { ...request, draft: false, files: [...request.files, { path: "docs/b.md", content: "b" }] },
      soon(),
    );
    expect(seen.filter((s) => s.path.endsWith("/git/blobs"))).toHaveLength(2);
    expect(seen.at(-1)?.body).toMatchObject({ draft: false });
  });

  it("a taken branch is Exists, and no pull request is attempted", async () => {
    const { change, seen } = make({
      ...happy,
      "POST /repos/example/infra/git/refs": {
        status: 422,
        body: fixture("change-ref-exists.json"),
      },
    });
    await expect(change.openPullRequest(request, soon())).rejects.toMatchObject({ code: "Exists" });
    expect(seen.some((s) => s.path.endsWith("/pulls"))).toBe(false);
  });

  it("an unknown repository or base is NotFound; a refused token is Forbidden", async () => {
    const none = make({});
    await expect(none.change.openPullRequest(request, soon())).rejects.toMatchObject({
      code: "NotFound",
    });
    const denied = make({
      ...happy,
      "POST /repos/example/infra/git/blobs": {
        status: 403,
        body: '{"message":"Resource not accessible"}',
      },
    });
    const err = await denied.change.openPullRequest(request, soon()).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "Forbidden" });
    expect((err as Error).message).not.toContain("Resource not accessible");
  });

  it("a rate-limit reply is a ForgeRateLimitedError carrying retry-after", async () => {
    const { change } = make({
      "GET /repos": { status: 429, body: "{}", headers: { "retry-after": "30" } },
    });
    const err = await change.openPullRequest(request, soon()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForgeRateLimitedError);
    expect((err as ForgeRateLimitedError).retryAfterSec).toBe(30);
  });

  it("a reply that is not the expected shape is Invalid", async () => {
    const { change } = make({
      ...happy,
      "POST /repos/example/infra/git/trees": { status: 201, body: "{}" },
    });
    const err = await change.openPullRequest(request, soon()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect(err).toMatchObject({ code: "Invalid" });
  });

  it("past its deadline it does not call", async () => {
    const { change, seen } = make(happy);
    await expect(change.openPullRequest(request, new Date(Date.now() - 1))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(seen).toEqual([]);
  });

  it("reads a file at a ref, decoded, and null when it is not there", async () => {
    const { change, seen } = make({
      "GET /repos/example/infra/contents/docs/runbooks/example.md": {
        body: fixture("change-contents.json"),
      },
    });
    const text = await change.readFile(
      { repo: "example/infra", ref: "main", path: "docs/runbooks/example.md" },
      soon(),
    );
    expect(text).toBe("Foo runbook\n\n1. Restart the relay.\n");
    expect(seen[0]?.path).toBe("/repos/example/infra/contents/docs/runbooks/example.md?ref=main");
    expect(
      await change.readFile({ repo: "example/infra", ref: "main", path: "docs/none.md" }, soon()),
    ).toBeNull();
  });
});
