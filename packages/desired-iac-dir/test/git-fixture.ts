// A throwaway git repository for the revision tests: the fixture tree copied into a temp directory
// and committed twice, the second commit bumping the web image. Nothing here touches a real repo.
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_REPO = join(dirname(fileURLToPath(import.meta.url)), "fixtures/repo");
export const WEB_FILE = "services/docker-example-01/web/compose.yaml";

const git = (cwd: string, ...args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      "git",
      [
        "-c",
        "user.name=Example",
        "-c",
        "user.email=example@example.internal",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "init.defaultBranch=main",
        ...args,
      ],
      { cwd, env: { PATH: process.env.PATH ?? "" } },
      (err, stdout) => (err ? reject(err) : resolve(stdout.trim())),
    );
  });

export interface GitFixture {
  readonly root: string;
  readonly first: string;
  readonly second: string;
}

export const makeGitFixture = async (): Promise<GitFixture> => {
  const root = await mkdtemp(join(tmpdir(), "iac-dir-git-"));
  await cp(FIXTURE_REPO, root, { recursive: true });
  await git(root, "init", "-q");
  await git(root, "add", ".");
  await git(root, "commit", "-q", "-m", "first");
  const first = await git(root, "rev-parse", "HEAD");
  const text = await readFile(join(root, WEB_FILE), "utf8");
  await writeFile(join(root, WEB_FILE), text.replace("web:1.0", "web:2.0"));
  await git(root, "commit", "-q", "-am", "second");
  const second = await git(root, "rev-parse", "HEAD");
  return { root, first, second };
};

/** The fixture tree copied without git history. */
export const makePlainFixture = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "iac-dir-plain-"));
  await cp(FIXTURE_REPO, root, { recursive: true });
  return root;
};
