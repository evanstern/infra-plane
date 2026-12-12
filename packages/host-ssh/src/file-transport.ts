// The ssh managed-directory transport (ADR-0062, spec 074). It gives the traefik-file adapter two
// fixed write operations over SFTP, plus a read, all confined to one configured directory:
//  - list: the regular files whose name starts with the prefix and ends in `.yml`, with content;
//  - write: a temporary file in that directory, then a rename over the target (atomic where the
//    server offers posix-rename, otherwise the old file is removed first, a window of one rename);
//  - remove: one file.
// SFTP is a file protocol: there is no shell, no command string and nothing to interpolate. Names
// are checked against the prefix before any request leaves, the directory is checked once at
// construction, host keys are strict (the known-hosts file of the collector adapter), and no
// credential reaches a message. The SFTP session is injected so tests need no network.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  isManagedName,
  type ManagedDirTransport,
  type ManagedFile,
  NetworkError,
  type NetworkErrorWord,
} from "@infra-plane/core";
import { Client, type SFTPWrapper } from "ssh2";
import { mapSshError, type SshFailureState } from "./errors.js";
import { checkHostKey, type HostKeyStatus, parseKnownHosts } from "./known-hosts.js";

/** One host to write to: a host-access entry's address, port, account and key text. */
export interface SshFileTargetConfig {
  readonly address: string;
  readonly port: number;
  readonly user: string;
  /** The key text, or a function that reads it at the moment of use; never logged. */
  readonly privateKey: string | (() => string);
  /** Public known-hosts lines held by the app; used before `knownHostsPath`. */
  readonly knownHosts?: readonly string[];
  readonly knownHostsPath?: string;
}

/** The file operations the transport uses, on one open SFTP session. */
export interface SftpSession {
  /** Names and kinds of the entries of a directory. */
  readdir(dir: string): Promise<readonly { readonly name: string; readonly isFile: boolean }[]>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  /** Renames over an existing target when it can; rejects when the server will not. */
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  /** Replaces the target atomically (posix-rename) when the server supports it; else rejects `unsupported`. */
  posixRename(from: string, to: string): Promise<void>;
  close(): void;
}

export interface SftpOpenRequest {
  readonly address: string;
  readonly port: number;
  readonly user: string;
  readonly privateKey: string;
  readonly deadline: Date;
  readonly checkHostKey: (key: Buffer) => HostKeyStatus;
}

/** Opens one SFTP session. Rejects only with NetworkError. */
export type OpenSftp = (req: SftpOpenRequest) => Promise<SftpSession>;

const wordOfHostFacts = (word: string): NetworkErrorWord => {
  switch (word) {
    case "unauthorized":
      return "auth";
    case "timeout":
      return "timeout";
    case "host-key-mismatch":
    case "unsupported":
      return "refused";
    default:
      return "unreachable";
  }
};

const MESSAGES: Record<NetworkErrorWord, string> = {
  unreachable: "the host could not be reached over SSH",
  auth: "the host refused the account or key",
  timeout: "the file operation did not finish before its deadline",
  refused: "the host refused the file operation or its key",
  conflict: "the file is not what was expected",
  unparseable: "the host answered in a form this adapter cannot read",
};

const cb = <T>(
  run: (done: (err: Error | null | undefined, value?: T) => void) => void,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    run((err, value) => (err ? reject(err) : resolve(value as T)));
  });

/** The real session: ssh2 with a key only, strict host key, SFTP subsystem. */
export const ssh2Sftp: OpenSftp = (req) =>
  new Promise<SftpSession>((resolve, reject) => {
    const state: SshFailureState = { hostKey: null, timedOut: false };
    const remaining = req.deadline.getTime() - Date.now();
    if (remaining <= 0) {
      reject(new NetworkError("timeout", MESSAGES.timeout));
      return;
    }
    const conn = new Client();
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.destroy();
      const hf = mapSshError(err, state);
      reject(new NetworkError(wordOfHostFacts(hf.word), MESSAGES[wordOfHostFacts(hf.word)]));
    };
    const timer = setTimeout(() => {
      state.timedOut = true;
      fail(null);
    }, remaining);
    conn.on("error", fail);
    conn.on("close", () => fail(null));
    conn.on("ready", () => {
      conn.sftp((err, sftp: SFTPWrapper) => {
        if (err) return fail(err);
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          readdir: (dir) =>
            cb<{ filename: string; attrs: { isFile(): boolean } }[]>((d) =>
              sftp.readdir(dir, d as never),
            ).then((l) => l.map((e) => ({ name: e.filename, isFile: e.attrs.isFile() }))),
          readFile: (path) =>
            cb<Buffer>((d) => sftp.readFile(path, d as never)).then((b) => b.toString("utf8")),
          writeFile: (path, content) =>
            cb<void>((d) => sftp.writeFile(path, content, { mode: 0o644 }, d as never)),
          rename: (a, b) => cb<void>((d) => sftp.rename(a, b, d as never)),
          unlink: (p) => cb<void>((d) => sftp.unlink(p, d as never)),
          posixRename: (a, b) =>
            typeof sftp.ext_openssh_rename === "function"
              ? cb<void>((d) => sftp.ext_openssh_rename(a, b, d as never))
              : Promise.reject(new NetworkError("refused", "posix-rename is not available")),
          close: () => conn.end(),
        });
      });
    });
    try {
      conn.connect({
        host: req.address,
        port: req.port,
        username: req.user,
        privateKey: req.privateKey,
        readyTimeout: remaining,
        tryKeyboard: false,
        hostVerifier: (key: Buffer | string, callback: (ok: boolean) => void) => {
          const blob = typeof key === "string" ? Buffer.from(key, "hex") : key;
          const status = req.checkHostKey(blob);
          if (status !== "match") state.hostKey = status;
          callback(status === "match");
        },
      });
    } catch (err) {
      fail(err);
    }
  });

export interface SshManagedDirOptions {
  /** One host, or a provider awaited at the start of every session. */
  readonly target: SshFileTargetConfig | (() => Promise<SshFileTargetConfig>);
  /** The one directory, absolute. */
  readonly dir: string;
  readonly prefix: string;
  readonly openSftp?: OpenSftp;
  readonly readFile?: (path: string) => string;
  readonly clock?: () => Date;
}

const DIR_RE = /^\/[A-Za-z0-9._/-]*$/;

export const createSshManagedDir = (opts: SshManagedDirOptions): ManagedDirTransport => {
  if (!DIR_RE.test(opts.dir) || opts.dir.split("/").includes("..")) {
    throw new NetworkError(
      "refused",
      "the managed directory must be an absolute path with no dot segments",
    );
  }
  const dir = opts.dir.replace(/\/+$/, "");
  const open = opts.openSftp ?? ssh2Sftp;
  const readText = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const clock = opts.clock ?? (() => new Date());
  const ok = (name: string): boolean =>
    name.endsWith(".yml") &&
    name.length > opts.prefix.length + ".yml".length &&
    isManagedName(name, opts.prefix);
  const must = (name: string): void => {
    if (!ok(name)) throw new NetworkError("refused", "that name is not a managed file name");
  };

  const session = async (deadline: Date): Promise<SftpSession> => {
    if (deadline.getTime() <= clock().getTime()) {
      throw new NetworkError("timeout", MESSAGES.timeout);
    }
    const t = typeof opts.target === "function" ? await opts.target() : opts.target;
    let known: ReturnType<typeof parseKnownHosts>;
    try {
      if (t.knownHosts && t.knownHosts.length > 0) known = parseKnownHosts(t.knownHosts.join("\n"));
      else if (t.knownHostsPath) known = parseKnownHosts(readText(t.knownHostsPath));
      else throw new Error("no known-hosts source");
    } catch {
      throw new NetworkError("refused", "the known-hosts file cannot be read");
    }
    let privateKey: string;
    try {
      privateKey = typeof t.privateKey === "function" ? t.privateKey() : t.privateKey;
    } catch (e) {
      if (e instanceof NetworkError) throw e;
      throw new NetworkError("refused", "the key is not available");
    }
    return open({
      address: t.address,
      port: t.port,
      user: t.user,
      privateKey,
      deadline,
      checkHostKey: (key) => checkHostKey(known, t.address, t.port, key),
    });
  };

  const withSession = async <T>(deadline: Date, fn: (s: SftpSession) => Promise<T>): Promise<T> => {
    const s = await session(deadline);
    try {
      return await fn(s);
    } catch (e) {
      if (e instanceof NetworkError) throw e;
      const msg = (e as { message?: unknown } | null)?.message;
      if (typeof msg === "string" && /permission denied/i.test(msg)) {
        throw new NetworkError("refused", MESSAGES.refused);
      }
      throw new NetworkError("unreachable", MESSAGES.unreachable);
    } finally {
      s.close();
    }
  };

  return {
    kind: "ssh",
    list: (deadline) =>
      withSession(deadline, async (s): Promise<readonly ManagedFile[]> => {
        const entries = (await s.readdir(dir)).filter((e) => e.isFile && ok(e.name));
        const out: ManagedFile[] = [];
        for (const e of [...entries].sort((a, b) => (a.name < b.name ? -1 : 1))) {
          out.push({ name: e.name, content: await s.readFile(`${dir}/${e.name}`) });
        }
        return out;
      }),
    write: async (name, content, deadline) => {
      must(name);
      return withSession(deadline, async (s) => {
        const tmp = `${dir}/${name}.${randomBytes(6).toString("hex")}.tmp`;
        const target = `${dir}/${name}`;
        try {
          await s.writeFile(tmp, content);
          try {
            await s.posixRename(tmp, target);
          } catch {
            try {
              await s.rename(tmp, target);
            } catch {
              await s.unlink(target).catch(() => undefined);
              await s.rename(tmp, target);
            }
          }
        } catch (e) {
          await s.unlink(tmp).catch(() => undefined);
          throw e;
        }
      });
    },
    remove: async (name, deadline) => {
      must(name);
      return withSession(deadline, (s) => s.unlink(`${dir}/${name}`));
    },
  };
};
