// Git memory adapter (spec 179 D2, ADR-0134). A local directory that is its own git repository.
// A note is a markdown file with front matter: `pending/<id>.md`, `accepted/<id>.md`,
// `expired/<id>.md`. Every change is one commit, authored as the app with the acting operator in
// the message. A dropped note is deleted in a commit. Push after each commit is optional and uses
// a token taken from an environment variable named in config; the token is handed to git through
// its own environment, never stored in the repository's config and never in a message or an error.
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  acceptedNote,
  expiredNote,
  type MemoryAcceptOptions,
  type MemoryChangeResult,
  type MemoryGuarded,
  type MemoryListOptions,
  type MemoryNote,
  type MemoryPage,
  type MemoryPort,
  type MemoryProposal,
  type MemoryState,
  memoryNoteSchema,
  newestFirst,
  newMemoryId,
  PortError,
  parseUndoToken,
  proposedNote,
  rankMemory,
  renewedNote,
  requireMemoryId,
  requireNote,
  restoredNote,
  unacceptedNote,
  undoToken,
  withinUndoWindow,
} from "@infra-plane/core";

export const MEMORY_GIT_DOC = "docs/memory/git.md";
const STATES: readonly MemoryState[] = ["pending", "accepted", "expired"];

export interface GitMemoryOptions {
  /** The repository directory; created and initialised when empty. */
  readonly dir: string;
  /** The git binary; default `git` on PATH. */
  readonly gitBin?: string;
  /** Remote URL, set as `origin`. Credentials never go in it. */
  readonly remote?: string;
  /** Push after each commit; default false. Needs `remote`. */
  readonly push?: boolean;
  /** The name of the environment variable that holds the push token. */
  readonly tokenEnv?: string;
  /** The environment to read `tokenEnv` from; default `process.env`. */
  readonly env?: NodeJS.ProcessEnv;
  readonly ids?: () => string;
}

export interface GitMemory extends MemoryPort {
  /** Creates the directory and repository if needed and proves git runs. Throws naming the doc page. */
  init(): Promise<void>;
}

/** Removes credentials from a URL and any `://user:pass@` from text. */
export const stripCredentials = (text: string): string =>
  text.replace(/(\w[\w+.-]*:\/\/)[^/@\s]*@/g, "$1");

const oneLine = (s: string): string => [...s].filter((c) => c >= " " && c !== "\u007f").join("");

/** `operator:ada` becomes `operator ada` in a commit message. */
const actorWords = (by: string): string => oneLine(by).replace(":", " ").slice(0, 120);

const render = (note: MemoryNote): string => {
  const { body, ...front } = note;
  const keys = Object.keys(front) as (keyof typeof front)[];
  const lines = keys
    .filter((k) => front[k] !== undefined)
    .map((k) => `${k}: ${JSON.stringify(front[k])}`);
  return `---\n${lines.join("\n")}\n---\n${body}\n`;
};

const parse = (text: string): MemoryNote => {
  if (!text.startsWith("---\n")) throw new PortError("Invalid", "a note has no front matter");
  const end = text.indexOf("\n---\n", 3);
  if (end < 0) throw new PortError("Invalid", "a note has no front matter");
  const front: Record<string, unknown> = {};
  for (const line of text.slice(4, end).split("\n")) {
    const at = line.indexOf(": ");
    if (at < 0) continue;
    try {
      front[line.slice(0, at)] = JSON.parse(line.slice(at + 2));
    } catch {
      throw new PortError("Invalid", "a note's front matter is not valid");
    }
  }
  const body = text.slice(end + 5).replace(/\n$/, "");
  const parsed = memoryNoteSchema.safeParse({ ...front, body });
  if (!parsed.success) throw new PortError("Invalid", "a note does not match the note format");
  return parsed.data;
};

const pathOf = (state: MemoryState, id: string): string => `${state}/${id}.md`;

export const createGitMemory = (opts: GitMemoryOptions): GitMemory => {
  const gitBin = opts.gitBin ?? "git";
  const env = opts.env ?? process.env;
  const nextId = opts.ids ?? ((): string => newMemoryId());
  const pushOn = opts.push === true && opts.remote !== undefined;
  let chain: Promise<unknown> = Promise.resolve();

  /** Serialises writes in this process (D2). */
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const git = (args: readonly string[], extraEnv: Record<string, string> = {}): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile(
        gitBin,
        // safe.directory: a mounted directory may belong to another uid than the container's user;
        // git refuses it otherwise. Scoped to this one directory, never "*". (TASK-217)
        ["-c", `safe.directory=${opts.dir}`, ...args],
        {
          cwd: opts.dir,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: "0",
            // The author and committer are set here, so no git config (and no writable HOME) is needed.
            GIT_AUTHOR_NAME: "infra-plane",
            GIT_AUTHOR_EMAIL: "memory@example.invalid",
            GIT_COMMITTER_NAME: "infra-plane",
            GIT_COMMITTER_EMAIL: "memory@example.invalid",
            ...extraEnv,
          },
          maxBuffer: 8 * 1024 * 1024,
        },
        (err, stdout, stderr) => {
          if (err) {
            const detail =
              stripCredentials(String(stderr || err.message))
                .trim()
                .split("\n")[0] ?? "";
            reject(new PortError("Unreachable", `git ${args[0] ?? ""} failed: ${detail}`.trim()));
            return;
          }
          resolve(stdout);
        },
      );
    });

  const pushEnv = (): Record<string, string> => {
    const name = opts.tokenEnv;
    const token = name === undefined ? undefined : env[name];
    if (!token) return {};
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    return {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
    };
  };

  const init = async (): Promise<void> => {
    try {
      await mkdir(opts.dir, { recursive: true });
      await access(opts.dir, constants.W_OK);
    } catch {
      throw new PortError(
        "Unreachable",
        `the memory directory is not writable (see ${MEMORY_GIT_DOC})`,
      );
    }
    try {
      await git(["--version"]);
    } catch {
      throw new PortError("Unreachable", `git could not be run (see ${MEMORY_GIT_DOC})`);
    }
    try {
      await access(join(opts.dir, ".git"));
    } catch {
      try {
        await git(["init", "-q", "-b", "main"]);
      } catch (err) {
        throw new PortError("Unreachable", `${(err as Error).message} (see ${MEMORY_GIT_DOC})`);
      }
    }
    if (opts.remote !== undefined) {
      try {
        await git(["remote", "set-url", "origin", opts.remote]);
      } catch {
        await git(["remote", "add", "origin", opts.remote]);
      }
    }
  };

  /** Stages everything and commits it as one change dated `at`; pushes when asked. */
  const commit = async (message: string, at: Date): Promise<string> => {
    await git(["add", "-A"]);
    const stamp = at.toISOString();
    await git(["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", message], {
      GIT_AUTHOR_DATE: stamp,
      GIT_COMMITTER_DATE: stamp,
    });
    const sha = (await git(["rev-parse", "HEAD"])).trim();
    if (pushOn) {
      try {
        await git(["push", "-q", "origin", "HEAD"], pushEnv());
      } catch {
        // The commit stands; the next push carries it.
      }
    }
    return sha;
  };

  const write = async (note: MemoryNote): Promise<void> => {
    const dir = join(opts.dir, note.state);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${note.id}.md`), render(note), "utf8");
  };

  const readState = async (id: string, state: MemoryState): Promise<MemoryNote | null> => {
    try {
      return parse(await readFile(join(opts.dir, pathOf(state, id)), "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  };

  const find = async (id: string): Promise<MemoryNote | null> => {
    requireMemoryId(id);
    for (const s of STATES) {
      const n = await readState(id, s);
      if (n) return n;
    }
    return null;
  };

  const readAll = async (state: MemoryState): Promise<MemoryNote[]> => {
    let names: string[];
    try {
      names = await readdir(join(opts.dir, state));
    } catch {
      return [];
    }
    const out: MemoryNote[] = [];
    for (const name of names) {
      if (!name.endsWith(".md")) continue;
      try {
        out.push(parse(await readFile(join(opts.dir, state, name), "utf8")));
      } catch {
        // A file edited by hand into something that is not a note is left alone and not listed.
      }
    }
    return out;
  };

  /** Writes `next` in its state's folder and removes the file from `from`'s, in one commit. */
  const move = async (
    from: MemoryState,
    next: MemoryNote,
    message: string,
    at: Date,
  ): Promise<string> => {
    if (from !== next.state) await rm(join(opts.dir, pathOf(from, next.id)), { force: true });
    await write(next);
    return commit(message, at);
  };

  const port: GitMemory = {
    init,
    capabilities: () => ({ adapter: "git" }),

    propose: (input: MemoryProposal) =>
      serial(async () => {
        const n = proposedNote(nextId(), input);
        await write(n);
        await commit(`memory: propose ${n.id} (${actorWords(input.by)})`, input.at);
        return n;
      }),

    get: (id) => find(id),

    async list(o: MemoryListOptions): Promise<MemoryPage> {
      const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
      const all = (await readAll(o.state)).sort(newestFirst);
      const start = o.cursor === undefined ? 0 : Number(o.cursor);
      if (!Number.isInteger(start) || start < 0) throw new PortError("Invalid", "bad cursor");
      return {
        items: all.slice(start, start + limit),
        nextCursor: start + limit < all.length ? String(start + limit) : null,
      };
    },

    accept: (id, o: MemoryAcceptOptions): Promise<MemoryChangeResult> =>
      serial(async () => {
        requireMemoryId(id);
        const before = requireNote(await find(id), "pending", o.expectedVersion);
        const next = acceptedNote(before, o);
        await move("pending", next, `memory: accept ${id} (${actorWords(o.by)})`, o.at);
        return { id, note: next, undoToken: undoToken("accept", next.version) };
      }),

    drop: (id, o: MemoryGuarded & { by: string; at: Date }): Promise<MemoryChangeResult> =>
      serial(async () => {
        requireMemoryId(id);
        const before = requireNote(await find(id), "pending", o.expectedVersion);
        await rm(join(opts.dir, pathOf("pending", id)), { force: true });
        const sha = await commit(`memory: drop ${id} (${actorWords(o.by)})`, o.at);
        return { id, note: null, undoToken: undoToken("drop", before.version, sha) };
      }),

    renew: (id, o: MemoryAcceptOptions): Promise<MemoryChangeResult> =>
      serial(async () => {
        requireMemoryId(id);
        const before = requireNote(await find(id), "accepted", o.expectedVersion);
        const next = renewedNote(before, o);
        await write(next);
        await commit(`memory: renew ${id} (${actorWords(o.by)})`, o.at);
        return { id, note: next, undoToken: null };
      }),

    undo: (id, token, o) =>
      serial(async () => {
        requireMemoryId(id);
        const t = parseUndoToken(token);
        if (t.kind === "accept") {
          const cur = await readState(id, "accepted");
          if (!cur || cur.version !== t.version) {
            throw new PortError("Conflict", "the note changed since; there is nothing to undo");
          }
          if (!cur.acceptedAt || !withinUndoWindow(new Date(cur.acceptedAt), o.at, o.windowMs)) {
            throw new PortError("Invalid", "Undo is no longer offered");
          }
          const back = unacceptedNote(cur);
          await move("accepted", back, `memory: undo accept ${id} (${actorWords(o.by)})`, o.at);
          return back;
        }
        if (await find(id)) throw new PortError("Conflict", "the note is back already");
        const sha = t.ref;
        if (sha === null || !/^[0-9a-f]{7,64}$/.test(sha)) {
          throw new PortError("Invalid", "that undo token is not for this note");
        }
        let before: MemoryNote;
        let changedAt: number;
        try {
          const changed = (await git(["show", "--name-status", "--format=%ct", sha]))
            .trim()
            .split("\n");
          if (!changed.includes(`D\t${pathOf("pending", id)}`)) throw new Error("not this note");
          changedAt = Number(changed[0]) * 1000;
          before = parse(
            await git(["show", `${sha}^:${pathOf("pending", id)}`]).then(
              (s) => `${s.replace(/\n$/, "")}\n`,
            ),
          );
        } catch {
          throw new PortError("Invalid", "that undo token is not for this note");
        }
        if (!withinUndoWindow(new Date(changedAt), o.at, o.windowMs + 999)) {
          throw new PortError("Invalid", "Undo is no longer offered");
        }
        const back = restoredNote(before);
        await write(back);
        await commit(`memory: undo drop ${id} (${actorWords(o.by)})`, o.at);
        return back;
      }),

    expire: (now, by) =>
      serial(async () => {
        const ids: string[] = [];
        const due = (await readAll("accepted"))
          .filter((n) => n.expiresAt !== null && Date.parse(n.expiresAt) <= now.getTime())
          .sort(newestFirst)
          .reverse();
        for (const n of due) {
          await move("accepted", expiredNote(n), `memory: expire ${n.id} (${actorWords(by)})`, now);
          ids.push(n.id);
        }
        return ids;
      }),

    async search(query, limit) {
      return rankMemory(await readAll("accepted"), query, limit);
    },

    async currentVersion(id) {
      requireMemoryId(id);
      return (await readState(id, "accepted"))?.version ?? null;
    },

    async counts() {
      const c: Record<MemoryState, number> = { pending: 0, accepted: 0, expired: 0 };
      for (const s of STATES) c[s] = (await readAll(s)).length;
      return c;
    },

    async lastChange() {
      try {
        const out = (await git(["log", "-1", "--format=%H%x1f%cI%x1f%s"])).trim();
        const [id, at, subject] = out.split("\u001f");
        return id && at && subject !== undefined ? { id, at, subject } : null;
      } catch {
        return null;
      }
    },
  };
  return port;
};
