import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sha = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");

export const tempRoot = (): Promise<string> => mkdtemp(join(tmpdir(), "backup-archive-"));
export const removeRoot = (root: string): Promise<void> =>
  rm(root, { recursive: true, force: true });

/** An mtime well past the in-progress window, on a whole second. */
export const OLD = new Date(Math.floor((Date.now() - 3_600_000) / 1000) * 1000);

export const put = async (
  root: string,
  service: string,
  name: string,
  data: string | Buffer,
  opts: { sidecar?: string | null; mtime?: Date } = {},
): Promise<void> => {
  const dir = join(root, service);
  await mkdir(dir, { recursive: true });
  const path = join(dir, name);
  await writeFile(path, data);
  const mtime = opts.mtime ?? OLD;
  await utimes(path, mtime, mtime);
  if (opts.sidecar !== null) {
    await writeFile(`${path}.sha256`, opts.sidecar ?? `${sha(data)}  ${name}\n`);
  }
};

/** Names, sizes, mtimes and contents of everything under the root. */
export const fingerprint = async (root: string): Promise<string> => {
  const parts: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else {
        const s = await stat(p);
        parts.push(`${p}|${s.size}|${s.mtimeMs}|${sha(await readFile(p))}`);
      }
    }
  };
  await walk(root);
  return parts.join("\n");
};
