// The ssh managed-directory transport (spec 074 T005): its names and directory are confined, it
// speaks only SFTP file operations, and it works end to end against an in-process ssh2 server on
// loopback with strict host keys. No other host is contacted.
import { createServer } from "node:net";
import { isNetworkError, NetworkError } from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  createSshManagedDir,
  type OpenSftp,
  type SftpSession,
  type SshFileTargetConfig,
} from "../src/index.js";
import { fixedEd25519Key } from "./support/fixed-keys.js";
import {
  blobOf,
  clientKey,
  hostKey,
  otherHostKey,
  type Running,
  startSftp,
} from "./support/sftp-server.js";

type SftpOpenRequestLike = Parameters<OpenSftp>[0];

const future = () => new Date(Date.now() + 10_000);
const target = (port = 22, over: Partial<SshFileTargetConfig> = {}): SshFileTargetConfig => ({
  address: "127.0.0.1",
  port,
  user: "svc-routes",
  privateKey: clientKey.private,
  knownHostsPath: "/unused/known_hosts",
  ...over,
});

/** A session over a Map, recording every call. */
const memorySession = (seed: Record<string, string> = {}) => {
  const files = new Map(Object.entries(seed));
  const calls: string[] = [];
  const s: SftpSession = {
    async readdir(dir) {
      calls.push(`readdir ${dir}`);
      return [...files.keys()]
        .filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/"))
        .map((p) => ({ name: p.slice(dir.length + 1), isFile: true }));
    },
    async readFile(p) {
      calls.push(`readFile ${p}`);
      return files.get(p) ?? "";
    },
    async writeFile(p, c) {
      calls.push(`writeFile ${p}`);
      files.set(p, c);
    },
    async rename(a, b) {
      calls.push(`rename ${a} ${b}`);
      files.set(b, files.get(a) ?? "");
      files.delete(a);
    },
    async unlink(p) {
      calls.push(`unlink ${p}`);
      files.delete(p);
    },
    async posixRename(a, b) {
      calls.push(`posixRename ${a} ${b}`);
      files.set(b, files.get(a) ?? "");
      files.delete(a);
    },
    close: () => calls.push("close"),
  };
  return { s, files, calls };
};

const make = (m: ReturnType<typeof memorySession>, open?: OpenSftp) =>
  createSshManagedDir({
    target: target(),
    dir: "/etc/traefik/dynamic/",
    prefix: "ip-",
    openSftp: open ?? (async () => m.s),
    readFile: () => "known",
  });

describe("ssh managed-directory transport (fake session)", () => {
  it("lists only prefixed .yml files in its one directory, with content", async () => {
    const m = memorySession({
      "/etc/traefik/dynamic/ip-a.yml": "A",
      "/etc/traefik/dynamic/static.yml": "S",
      "/etc/traefik/dynamic/ip-b.yml.bak": "B",
      "/etc/traefik/dynamic/sub/ip-c.yml": "C",
    });
    expect(await make(m).list(future())).toEqual([{ name: "ip-a.yml", content: "A" }]);
    expect(m.calls).toEqual([
      "readdir /etc/traefik/dynamic",
      "readFile /etc/traefik/dynamic/ip-a.yml",
      "close",
    ]);
  });

  it("writes a temporary file in the directory, then renames it over the target", async () => {
    const m = memorySession();
    await make(m).write("ip-a.yml", "new", future());
    const [w, r] = m.calls;
    expect(w).toMatch(/^writeFile \/etc\/traefik\/dynamic\/ip-a\.yml\.[0-9a-f]{12}\.tmp$/);
    expect(r).toMatch(
      /^posixRename \/etc\/traefik\/dynamic\/ip-a\.yml\.[0-9a-f]{12}\.tmp \/etc\/traefik\/dynamic\/ip-a\.yml$/,
    );
    expect([...m.files.keys()]).toEqual(["/etc/traefik/dynamic/ip-a.yml"]);
  });

  it("falls back to a plain rename, then to remove-and-rename, and cleans up on failure", async () => {
    const m = memorySession({ "/etc/traefik/dynamic/ip-a.yml": "old" });
    let renames = 0;
    m.s.posixRename = async () => {
      throw new Error("no posix-rename");
    };
    m.s.rename = async (a, b) => {
      renames++;
      if (renames === 1) throw new Error("Failure");
      m.files.set(b, m.files.get(a) ?? "");
      m.files.delete(a);
    };
    await make(m).write("ip-a.yml", "new", future());
    expect(m.files.get("/etc/traefik/dynamic/ip-a.yml")).toBe("new");
    expect(m.calls.some((c) => c === "unlink /etc/traefik/dynamic/ip-a.yml")).toBe(true);

    const bad = memorySession();
    bad.s.writeFile = async () => {
      throw new Error("disk full");
    };
    const e = await make(bad)
      .write("ip-a.yml", "x", future())
      .catch((x: unknown) => x);
    expect(isNetworkError(e, "unreachable")).toBe(true);
  });

  it("removes one named file", async () => {
    const m = memorySession({ "/etc/traefik/dynamic/ip-a.yml": "A" });
    await make(m).remove("ip-a.yml", future());
    expect(m.calls).toContain("unlink /etc/traefik/dynamic/ip-a.yml");
    expect(m.files.size).toBe(0);
  });

  it("refuses any name outside the prefix before it opens a session", async () => {
    let opened = 0;
    const m = memorySession();
    const t = make(m, async () => {
      opened++;
      return m.s;
    });
    for (const name of [
      "static.yml",
      "../ip-a.yml",
      "ip-a/b.yml",
      ".ip-a.yml",
      "ip-a.txt",
      "ip-.yml",
      "ip-a.yml; rm -rf",
    ]) {
      expect(
        isNetworkError(await t.write(name, "x", future()).catch((e: unknown) => e), "refused"),
      ).toBe(true);
      expect(
        isNetworkError(await t.remove(name, future()).catch((e: unknown) => e), "refused"),
      ).toBe(true);
    }
    expect(opened).toBe(0);
  });

  it("refuses a directory that is relative or has dot segments, and a past deadline", async () => {
    for (const dir of ["relative", "/a/../b", "/a b", "/a;b", "/a$(x)"]) {
      expect(() =>
        createSshManagedDir({
          target: target(),
          dir,
          prefix: "ip-",
          openSftp: async () => memorySession().s,
        }),
      ).toThrow(NetworkError);
    }
    const e = await make(memorySession())
      .list(new Date(Date.now() - 1))
      .catch((x: unknown) => x);
    expect(isNetworkError(e, "timeout")).toBe(true);
  });

  it("awaits a target provider at the start of every session, with a lazy key and known-hosts lines", async () => {
    const m = memorySession();
    const seen: SftpOpenRequestLike[] = [];
    let calls = 0;
    let keyReads = 0;
    const t = createSshManagedDir({
      target: async () => {
        calls++;
        return {
          address: `host-${calls}.example.internal`,
          port: 2200 + calls,
          user: "svc-routes",
          privateKey: () => {
            keyReads++;
            return `key-${calls}`;
          },
          knownHosts: ["[a]:1 ssh-ed25519 AAAA"],
        };
      },
      dir: "/d",
      prefix: "ip-",
      openSftp: async (req) => {
        seen.push(req);
        return m.s;
      },
      readFile: () => {
        throw new Error("the path must not be read when lines are given");
      },
    });
    await t.list(future());
    await t.list(future());
    expect(calls).toBe(2);
    expect(keyReads).toBe(2);
    expect(seen.map((r) => [r.address, r.port, r.privateKey])).toEqual([
      ["host-1.example.internal", 2201, "key-1"],
      ["host-2.example.internal", 2202, "key-2"],
    ]);
  });

  it("refuses a target with neither known-hosts lines nor a path, and passes a provider error on", async () => {
    const none = createSshManagedDir({
      target: () => Promise.resolve({ address: "h", port: 22, user: "u", privateKey: "k" }),
      dir: "/d",
      prefix: "ip-",
      openSftp: async () => memorySession().s,
    });
    expect(isNetworkError(await none.list(future()).catch((e: unknown) => e), "refused")).toBe(
      true,
    );
    const boom = createSshManagedDir({
      target: () => Promise.reject(new NetworkError("refused", "no such host")),
      dir: "/d",
      prefix: "ip-",
      openSftp: async () => memorySession().s,
    });
    const e = await boom.list(future()).catch((x: unknown) => x);
    expect(isNetworkError(e, "refused")).toBe(true);
    expect((e as Error).message).toBe("no such host");
  });

  it("maps an unreadable known-hosts file to refused", async () => {
    const t = createSshManagedDir({
      target: target(),
      dir: "/d",
      prefix: "ip-",
      openSftp: async () => memorySession().s,
      readFile: () => {
        throw new Error("nope");
      },
    });
    expect(isNetworkError(await t.list(future()).catch((e: unknown) => e), "refused")).toBe(true);
  });
});

// ---- the real ssh2 client against an in-process SFTP server ----------------------------------

const known = (port: number, publicKey: string) =>
  `[127.0.0.1]:${port} ssh-ed25519 ${blobOf(publicKey).toString("base64")}\n`;

let running: Running | undefined;
afterEach(async () => {
  await running?.close();
  running = undefined;
});

describe("ssh managed-directory transport (ssh2 against a local SFTP server)", () => {
  const D = "/etc/traefik/dynamic";
  const real = (port: number, publicKey = hostKey.public) =>
    createSshManagedDir({
      target: target(port),
      dir: D,
      prefix: "ip-",
      readFile: () => known(port, publicKey),
    });

  it("writes, lists, overwrites and removes over a verified host key", async () => {
    running = await startSftp();
    running.files.set(`${D}/static.yml`, "keep");
    const t = real(running.port);
    await t.write("ip-a.yml", "one\n", future());
    await t.write("ip-a.yml", "two\n", future());
    expect(await t.list(future())).toEqual([{ name: "ip-a.yml", content: "two\n" }]);
    expect(running.files.get(`${D}/static.yml`)).toBe("keep");
    expect([...running.files.keys()].filter((k) => k.endsWith(".tmp"))).toEqual([]);
    await t.remove("ip-a.yml", future());
    expect(await t.list(future())).toEqual([]);
    expect(running.files.get(`${D}/static.yml`)).toBe("keep");
    // Only file operations inside the one directory were requested.
    for (const op of running.ops) expect(op).toContain(D);
  }, 30_000);

  it("refuses a host whose key is not in the known-hosts file, without writing", async () => {
    running = await startSftp();
    const t = real(running.port, otherHostKey.public);
    const e = await t.write("ip-a.yml", "x", future()).catch((x: unknown) => x);
    expect(isNetworkError(e, "refused")).toBe(true);
    expect(running.files.size).toBe(0);
  }, 30_000);

  it("maps a refused key to auth and a closed port to unreachable", async () => {
    running = await startSftp();
    const t = createSshManagedDir({
      target: target(running.port, { privateKey: fixedEd25519Key(0x33).private }),
      dir: D,
      prefix: "ip-",
      readFile: () => known(running?.port ?? 0, hostKey.public),
    });
    expect(isNetworkError(await t.list(future()).catch((e: unknown) => e), "auth")).toBe(true);

    const free: number = await new Promise((r) => {
      const s = createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => r(p));
      });
    });
    const gone = createSshManagedDir({
      target: target(free),
      dir: D,
      prefix: "ip-",
      readFile: () => known(free, hostKey.public),
    });
    expect(isNetworkError(await gone.list(future()).catch((e: unknown) => e), "unreachable")).toBe(
      true,
    );
  }, 30_000);
});
