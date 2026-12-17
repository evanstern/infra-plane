import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGitMemory, stripCredentials } from "../src/index.js";

const T0 = new Date("2026-12-17T10:00:00.000Z");
const at = (m: number): Date => new Date(T0.getTime() + m * 60_000);
const provenance = {
  proposer: { kind: "assistant" as const, id: "assistant" },
  auditSeqs: [],
  tainted: false,
  verdicts: [],
};
const git = (dir: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd: dir, encoding: "utf8" });

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ip-memory-git-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("memory-git", () => {
  it("initialises an empty directory as its own repository", async () => {
    const m = createGitMemory({ dir: join(dir, "wiki") });
    await m.init();
    expect(git(join(dir, "wiki"), "rev-parse", "--is-inside-work-tree").trim()).toBe("true");
    expect(await m.lastChange()).toBeNull();
  });

  it("writes one commit per change and shows each in the history", async () => {
    const m = createGitMemory({ dir });
    await m.init();
    const n = await m.propose({
      draft: { title: "Backup share", body: "Mounted read-only on purpose.", tags: ["backup"] },
      provenance,
      by: "system",
      at: at(0),
    });
    const acc = await m.accept(n.id, {
      expectedVersion: 1,
      by: "operator:ada",
      at: at(1),
      expiresAt: at(9999),
    });
    await m.undo(n.id, acc.undoToken ?? "", { by: "operator:ada", at: at(2), windowMs: 900_000 });
    const dropped = await m.drop(n.id, { expectedVersion: 3, by: "operator:ada", at: at(3) });
    await m.undo(n.id, dropped.undoToken ?? "", {
      by: "operator:ada",
      at: at(4),
      windowMs: 900_000,
    });
    const log = git(dir, "log", "--format=%s").trim().split("\n").reverse();
    expect(log).toEqual([
      `memory: propose ${n.id} (system)`,
      `memory: accept ${n.id} (operator ada)`,
      `memory: undo accept ${n.id} (operator ada)`,
      `memory: drop ${n.id} (operator ada)`,
      `memory: undo drop ${n.id} (operator ada)`,
    ]);
    expect(git(dir, "log", "-1", "--format=%an").trim()).toBe("infra-plane");
    expect((await m.lastChange())?.subject).toBe(`memory: undo drop ${n.id} (operator ada)`);
  });

  it("keeps notes as markdown with front matter in the state's folder", async () => {
    const m = createGitMemory({ dir });
    await m.init();
    const n = await m.propose({
      draft: {
        title: "Kernel",
        body: "Restart the media stack.\n\nSecond paragraph --- kept.",
        tags: [],
      },
      provenance,
      by: "system",
      at: at(0),
    });
    expect(await readdir(join(dir, "pending"))).toEqual([`${n.id}.md`]);
    const text = await readFile(join(dir, "pending", `${n.id}.md`), "utf8");
    expect(text.startsWith("---\nid: ")).toBe(true);
    expect(text).toContain('state: "pending"');
    expect(text.endsWith("Restart the media stack.\n\nSecond paragraph --- kept.\n")).toBe(true);
    expect((await m.get(n.id))?.body).toBe(
      "Restart the media stack.\n\nSecond paragraph --- kept.",
    );
    await m.accept(n.id, { expectedVersion: 1, by: "x", at: at(1), expiresAt: at(100) });
    expect(await readdir(join(dir, "accepted"))).toEqual([`${n.id}.md`]);
    expect(await readdir(join(dir, "pending"))).toEqual([]);
    await m.expire(at(200), "system");
    expect(await readdir(join(dir, "expired"))).toEqual([`${n.id}.md`]);
  });

  it("does not list a file that is not a note", async () => {
    const m = createGitMemory({ dir });
    await m.init();
    await m.propose({
      draft: { title: "Ok", body: "fine", tags: [] },
      provenance,
      by: "s",
      at: at(0),
    });
    await writeFile(join(dir, "pending", "junk.md"), "not a note", "utf8");
    expect((await m.list({ state: "pending" })).items).toHaveLength(1);
  });

  it("pushes to a remote after each commit and never writes the token anywhere", async () => {
    const remote = join(dir, "remote.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
    const work = join(dir, "work");
    const m = createGitMemory({
      dir: work,
      remote,
      push: true,
      tokenEnv: "TEST_MEMORY_TOKEN",
      env: { TEST_MEMORY_TOKEN: "s3cret-token" },
    });
    await m.init();
    const n = await m.propose({
      draft: { title: "T", body: "b", tags: [] },
      provenance,
      by: "s",
      at: at(0),
    });
    expect(git(remote, "log", "main", "--format=%s").trim()).toBe(`memory: propose ${n.id} (s)`);
    const config = await readFile(join(work, ".git", "config"), "utf8");
    expect(config).not.toContain("s3cret-token");
    expect(git(work, "log", "--all", "-p")).not.toContain("s3cret-token");
  });

  it("does not push unless asked", async () => {
    const remote = join(dir, "remote.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
    const m = createGitMemory({ dir: join(dir, "work"), remote });
    await m.init();
    await m.propose({ draft: { title: "T", body: "b", tags: [] }, provenance, by: "s", at: at(0) });
    expect(() => git(remote, "log", "main")).toThrow();
  });

  it("names the doc page when git is missing", async () => {
    const m = createGitMemory({ dir, gitBin: "git-that-does-not-exist" });
    await expect(m.init()).rejects.toThrow(/docs\/memory\/git\.md/);
  });

  it("names the doc page when the directory cannot be written", async () => {
    const file = join(dir, "afile");
    await writeFile(file, "x");
    const m = createGitMemory({ dir: join(file, "sub") });
    await expect(m.init()).rejects.toThrow(/docs\/memory\/git\.md/);
  });

  it("serialises concurrent writes", async () => {
    const m = createGitMemory({ dir });
    await m.init();
    const notes = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        m.propose({
          draft: { title: `N${i}`, body: `body ${i}`, tags: [] },
          provenance,
          by: "s",
          at: at(i),
        }),
      ),
    );
    expect(new Set(notes.map((n) => n.id)).size).toBe(4);
    expect(git(dir, "log", "--format=%s").trim().split("\n")).toHaveLength(4);
  });
});

describe("stripCredentials", () => {
  it("removes user info from URLs", () => {
    expect(stripCredentials("fatal: https://user:tok@example.internal/x.git")).toBe(
      "fatal: https://example.internal/x.git",
    );
  });
});
