import { rm } from "node:fs/promises";
import { PortError } from "@infra-plane/core";
import { desiredStateContract } from "@infra-plane/core/test/contract";
import { afterAll, describe, expect, it } from "vitest";
import { createIacDirDesiredState } from "../src/index.js";
import { makeGitFixture, makePlainFixture, WEB_FILE } from "./git-fixture.js";

const PATTERNS = ["services/{host}/{stack}/compose.yaml"];
const stacks = [
  { host: "docker-example-01", stack: "web" },
  { host: "docker-example-02", stack: "metrics" },
];
const web = { host: "docker-example-01", stack: "web" };
const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

desiredStateContract("desired-iac-dir (git checkout)", async () => {
  const g = await makeGitFixture();
  dirs.push(g.root);
  return {
    port: createIacDirDesiredState({ id: "repo", root: g.root, patterns: PATTERNS }),
    expected: { id: "repo", adapter: "iac-dir", role: "declared", units: true, stacks },
    revisions: {
      stack: web,
      kind: "git",
      history: true,
      current: { path: WEB_FILE, contains: "web:2.0" },
      older: { revision: g.first, path: WEB_FILE, contains: "web:1.0", notContains: "web:2.0" },
    },
    async cleanup() {},
  };
});

desiredStateContract("desired-iac-dir (plain directory)", async () => {
  const root = await makePlainFixture();
  dirs.push(root);
  return {
    port: createIacDirDesiredState({ id: "repo", root, patterns: PATTERNS }),
    expected: { id: "repo", adapter: "iac-dir", role: "declared", units: true, stacks },
    revisions: {
      stack: web,
      kind: "content-hash",
      history: false,
      current: { path: WEB_FILE, contains: "web:1.0" },
    },
    async cleanup() {},
  };
});

describe("iac-dir revisions", () => {
  it("names the head commit, and moves when a commit lands", async () => {
    const g = await makeGitFixture();
    dirs.push(g.root);
    const port = createIacDirDesiredState({ id: "repo", root: g.root, patterns: PATTERNS });
    expect((await port.revision(web)).revision).toBe(g.second);
    const old = await port.files(web, g.first);
    expect(old.map((f) => f.path)).toEqual([WEB_FILE]);
  });

  it("refuses a revision that is not hex, so it can never pass for a git option", async () => {
    const g = await makeGitFixture();
    dirs.push(g.root);
    const port = createIacDirDesiredState({ id: "repo", root: g.root, patterns: PATTERNS });
    const err = await port.files(web, "--output=/tmp/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("NotFound");
  });

  it("changes the content hash when a file changes", async () => {
    const root = await makePlainFixture();
    dirs.push(root);
    const port = createIacDirDesiredState({ id: "repo", root, patterns: PATTERNS });
    const a = await port.revision(web);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      `${root}/${WEB_FILE}`,
      "services:\n  app:\n    image: example.internal/web:9\n",
    );
    const b = await port.revision(web);
    expect(b.revision).not.toBe(a.revision);
    expect(a.revision).toMatch(/^[0-9a-f]{64}$/);
  });
});
