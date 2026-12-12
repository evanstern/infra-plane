// The local managed-directory transport: a directory mounted into infra-plane. It is made for one
// directory and one name prefix and touches nothing else: names are checked (no separator, no
// leading dot, the prefix required, `.yml` only), a write goes to a temporary file in the same
// directory and is renamed over the target, so the proxy never reads a half file (R2).
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  isManagedName,
  type ManagedDirTransport,
  type ManagedFile,
  NetworkError,
} from "@infra-plane/core";

export interface LocalTransportOptions {
  readonly dir: string;
  readonly prefix: string;
}

const guard = (deadline: Date): void => {
  if (deadline.getTime() <= Date.now()) {
    throw new NetworkError("timeout", "the deadline had already passed");
  }
};

const wrap = (e: unknown): NetworkError => {
  if (e instanceof NetworkError) return e;
  const code = (e as { code?: unknown } | null)?.code;
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    return new NetworkError("refused", "the managed directory refused the operation");
  }
  return new NetworkError("unreachable", "the managed directory could not be reached");
};

export const createLocalTransport = (opts: LocalTransportOptions): ManagedDirTransport => {
  const ok = (name: string): boolean =>
    name.endsWith(".yml") &&
    name.length > opts.prefix.length + ".yml".length &&
    isManagedName(name, opts.prefix);
  const must = (name: string): void => {
    if (!ok(name)) {
      throw new NetworkError("refused", "that name is not a managed file name");
    }
  };
  return {
    kind: "local",
    async list(deadline): Promise<readonly ManagedFile[]> {
      guard(deadline);
      try {
        const names = (await readdir(opts.dir)).filter(ok).sort();
        const out: ManagedFile[] = [];
        for (const name of names) {
          const path = join(opts.dir, name);
          if (!(await stat(path)).isFile()) continue;
          out.push({ name, content: await readFile(path, "utf8") });
        }
        return out;
      } catch (e) {
        throw wrap(e);
      }
    },
    async write(name, content, deadline) {
      guard(deadline);
      must(name);
      const tmp = join(opts.dir, `${name}.${randomBytes(6).toString("hex")}.tmp`);
      try {
        await writeFile(tmp, content, { encoding: "utf8", mode: 0o644, flag: "wx" });
        await rename(tmp, join(opts.dir, name));
      } catch (e) {
        await rm(tmp, { force: true }).catch(() => undefined);
        throw wrap(e);
      }
    },
    async remove(name, deadline) {
      guard(deadline);
      must(name);
      try {
        await rm(join(opts.dir, name));
      } catch (e) {
        throw wrap(e);
      }
    },
  };
};

/** Creates the directory when it is missing; for tests and first set-up. */
export const ensureDir = (dir: string): Promise<string | undefined> =>
  mkdir(dir, { recursive: true });
