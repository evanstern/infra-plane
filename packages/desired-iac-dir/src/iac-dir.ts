// The `iac-dir` desired-state adapter (spec 056): reads compose files from a directory (a checkout
// the deployment keeps fresh) through a layout manifest of path patterns and a host-name map. It
// makes no assumption about the repository's shape. Read only: it never writes, never runs a
// command, and never follows a symbolic link out of the root.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import {
  type DeclaredStack,
  type DesiredStateDescription,
  type DesiredStateIssue,
  type DesiredStateList,
  type DesiredStatePort,
  type DesiredStateRole,
  PortError,
  type StackFile,
  type StackRef,
  type StackRevision,
} from "@infra-plane/core";
import { readCompose } from "./compose.js";
import { type CompiledPattern, compilePattern } from "./layout.js";

export interface IacDirOptions {
  /** The source id from configuration. */
  readonly id: string;
  /** Default `declared`. */
  readonly role?: DesiredStateRole;
  /** The directory the patterns are relative to. */
  readonly root: string;
  /** Path patterns, for example `services/{host}/{stack}/compose.yaml`. At least one. */
  readonly patterns: readonly string[];
  /** Repository host name to runtime host name; a name not listed passes through. */
  readonly hosts?: Readonly<Record<string, string>>;
  /** The host of every stack, for patterns with no `{host}`. */
  readonly host?: string;
  /** Larger files are reported, not read. Default 1 MiB. */
  readonly maxFileBytes?: number;
}

const DEFAULT_MAX_FILE_BYTES = 1_048_576;
const GIT_REVISION = /^[0-9a-f]{7,64}$/;
const GIT_TIMEOUT_MS = 15_000;

/** Runs git as an argument vector (no shell) in `root`; resolves its stdout or rejects. */
const git = (root: string, args: readonly string[], maxBuffer: number): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", root, ...args],
      {
        env: { PATH: process.env.PATH ?? "", GIT_TERMINAL_PROMPT: "0" },
        timeout: GIT_TIMEOUT_MS,
        maxBuffer,
        encoding: "utf8",
      },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });

/** The commit `.git/HEAD` names, read from the files (HEAD, the ref, packed refs); null if unreadable. */
const readHead = async (root: string): Promise<string | null> => {
  try {
    const head = (await readFile(`${root}/.git/HEAD`, "utf8")).trim();
    if (/^[0-9a-f]{40,64}$/.test(head)) return head;
    const m = /^ref:\s*(\S+)$/.exec(head);
    if (!m?.[1]) return null;
    const ref = m[1];
    try {
      const v = (await readFile(`${root}/.git/${ref}`, "utf8")).trim();
      if (/^[0-9a-f]{40,64}$/.test(v)) return v;
    } catch {
      // a packed ref
    }
    const packed = await readFile(`${root}/.git/packed-refs`, "utf8");
    for (const line of packed.split("\n")) {
      const [sha, name] = line.trim().split(" ");
      if (name === ref && sha && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
    }
  } catch {
    // not a readable checkout
  }
  return null;
};

const isGitRoot = async (root: string): Promise<boolean> => {
  try {
    return (await stat(`${root}/.git`)).isDirectory();
  } catch {
    return false;
  }
};

interface Match {
  readonly path: readonly string[];
  readonly host: string;
  readonly stack: string;
}

export const createIacDirDesiredState = (opts: IacDirOptions): DesiredStatePort => {
  if (opts.patterns.length === 0) {
    throw new PortError("Invalid", "a layout manifest needs at least one pattern");
  }
  const patterns = opts.patterns.map((p) => compilePattern(p, opts.host !== undefined));
  const maxBytes = opts.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const role = opts.role ?? "declared";
  const hostOf = (repoHost: string): string => opts.hosts?.[repoHost] ?? repoHost;

  const entries = async (dir: string, root: boolean): Promise<Dirent[]> => {
    try {
      return await readdir(dir, { withFileTypes: true });
    } catch {
      if (root) {
        throw new PortError("Unreachable", `root directory ${opts.root} cannot be read`);
      }
      return [];
    }
  };

  /** Every file the pattern matches, in name order. */
  const walk = async (p: CompiledPattern): Promise<Match[]> => {
    const out: Match[] = [];
    const visit = async (
      dir: string,
      depth: number,
      path: readonly string[],
      host: string | null,
      stack: string | null,
    ): Promise<void> => {
      const seg = p.segments[depth];
      if (!seg) return;
      const last = depth === p.segments.length - 1;
      const list = (await entries(dir, depth === 0)).sort((a, b) => a.name.localeCompare(b.name));
      for (const e of list) {
        if (!(last ? e.isFile() : e.isDirectory())) continue;
        if (seg.literal !== null) {
          if (e.name !== seg.literal) continue;
        } else {
          // Placeholders and wildcards never reach into dot entries (.git and the like).
          if (e.name.startsWith(".")) continue;
        }
        const m = seg.regex.exec(e.name);
        if (!m) continue;
        const nextHost = m.groups?.host ?? host;
        const nextStack = m.groups?.stack ?? stack;
        const next = [...path, e.name];
        if (last) {
          const h = nextHost ?? opts.host;
          if (h !== undefined && nextStack !== null) {
            out.push({ path: next, host: hostOf(h), stack: nextStack });
          }
        } else {
          await visit(`${dir}/${e.name}`, depth + 1, next, nextHost, nextStack);
        }
      }
    };
    await visit(opts.root, 0, [], null, null);
    return out;
  };

  const describe = (): DesiredStateDescription => ({
    id: opts.id,
    adapter: "iac-dir",
    role,
    units: true,
  });

  /** The repository paths of the files that declare one stack, in path order. */
  const stackPaths = async (ref: StackRef): Promise<string[]> => {
    const out = new Set<string>();
    for (const p of patterns) {
      for (const m of await walk(p)) {
        if (m.host === ref.host && m.stack === ref.stack) out.add(m.path.join("/"));
      }
    }
    return [...out].sort();
  };

  const requireRoot = async (): Promise<void> => {
    try {
      if ((await stat(opts.root)).isDirectory()) return;
    } catch {
      // falls through
    }
    throw new PortError("Unreachable", `root directory ${opts.root} cannot be read`);
  };

  const gitFile = async (rev: string, path: string): Promise<string | null> => {
    try {
      return await git(opts.root, ["show", `${rev}:${path}`], maxBytes);
    } catch {
      return null;
    }
  };

  const diskFiles = async (paths: readonly string[]): Promise<StackFile[]> => {
    const files: StackFile[] = [];
    for (const path of paths) {
      try {
        if ((await stat(`${opts.root}/${path}`)).size > maxBytes) continue;
        files.push({ path, content: await readFile(`${opts.root}/${path}`, "utf8") });
      } catch {
        // an unreadable file is left out; list() reports it
      }
    }
    return files;
  };

  const contentHash = (files: readonly StackFile[]): string => {
    const h = createHash("sha256");
    for (const f of files) h.update(`${f.path}\0${f.content}\0`);
    return h.digest("hex");
  };

  const known = async (ref: StackRef): Promise<string[]> => {
    await requireRoot();
    const paths = await stackPaths(ref);
    if (paths.length === 0) {
      throw new PortError("NotFound", `no file under the root declares ${ref.host}/${ref.stack}`);
    }
    return paths;
  };

  return {
    describe,
    async revision(ref): Promise<StackRevision> {
      const paths = await known(ref);
      if (await isGitRoot(opts.root)) {
        const head = await readHead(opts.root);
        if (head) return { revision: head, kind: "git", history: true };
      }
      return {
        revision: contentHash(await diskFiles(paths)),
        kind: "content-hash",
        history: false,
      };
    },
    async files(ref, revision): Promise<readonly StackFile[]> {
      const paths = await known(ref);
      if (await isGitRoot(opts.root)) {
        if (!GIT_REVISION.test(revision)) {
          throw new PortError("NotFound", "that is not a revision of this repository");
        }
        try {
          await git(opts.root, ["cat-file", "-e", `${revision}^{commit}`], 1024);
        } catch {
          throw new PortError("NotFound", `no revision ${revision} in the repository`);
        }
        const files: StackFile[] = [];
        for (const path of paths) {
          const content = await gitFile(revision, path);
          if (content !== null) files.push({ path, content });
        }
        if (files.length === 0) {
          throw new PortError(
            "NotFound",
            `${ref.host}/${ref.stack} has no declared file at revision ${revision}`,
          );
        }
        return files;
      }
      const files = await diskFiles(paths);
      if (contentHash(files) !== revision) {
        throw new PortError(
          "Unsupported",
          "this source is not a git checkout and keeps no history",
        );
      }
      return files;
    },
    async list(): Promise<DesiredStateList> {
      // A missing root is a source that cannot be read at all, not an empty one.
      try {
        const s = await stat(opts.root);
        if (!s.isDirectory()) throw new Error("not a directory");
      } catch {
        throw new PortError("Unreachable", `root directory ${opts.root} cannot be read`);
      }
      const stacks: DeclaredStack[] = [];
      const issues: DesiredStateIssue[] = [];
      const seen = new Map<string, string>();
      let matched = 0;
      for (const p of patterns) {
        for (const m of await walk(p)) {
          matched += 1;
          const file = m.path.join("/");
          const key = `${m.host}/${m.stack}`;
          const first = seen.get(key);
          if (first !== undefined) {
            issues.push({
              file,
              message: `declares ${key}, already declared by ${first}; ignored`,
              host: m.host,
              stack: m.stack,
            });
            continue;
          }
          seen.set(key, file);
          const abs = `${opts.root}/${file}`;
          const fail = (message: string): void => {
            issues.push({ file, message, host: m.host, stack: m.stack });
          };
          let text: string;
          try {
            const size = (await stat(abs)).size;
            if (size > maxBytes) {
              fail(`the file is larger than ${maxBytes} bytes and was not read`);
              continue;
            }
            text = await readFile(abs, "utf8");
          } catch {
            fail("the file cannot be read");
            continue;
          }
          const parsed = readCompose(text, file);
          if (!parsed.ok) {
            fail(parsed.message);
            continue;
          }
          stacks.push({
            sourceId: opts.id,
            host: m.host,
            stack: m.stack,
            units: parsed.units,
            file,
          });
        }
      }
      if (matched === 0) {
        issues.push({
          file: null,
          message: `no file under the root matches ${opts.patterns.join(" or ")}`,
          host: null,
          stack: null,
        });
      }
      return { stacks, issues };
    },
  };
};
