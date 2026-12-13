// The real ssh2 transport against an in-process ssh2 server on loopback: strict host-key checking,
// key authentication, the one command and its stdin, and the failure words. No other host is
// contacted.
import { readFileSync } from "node:fs";
import { createServer, type Server as NetServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isHostFactsError } from "@infra-plane/core";
import { Server, utils } from "ssh2";
import { afterEach, describe, expect, it } from "vitest";
import {
  COLLECTOR_PATH,
  COLLECTOR_SCRIPT,
  createSshHostFacts,
  type SshTargetConfig,
} from "../src/index.js";
import { fixedEd25519Key } from "./support/fixed-keys.js";

const fixtureText = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures", "apt-nosudo.txt"),
  "utf8",
);

const hostKey = fixedEd25519Key(0x11);
const otherHostKey = fixedEd25519Key(0x12);
const clientKey = fixedEd25519Key(0x13);
const strangerKey = fixedEd25519Key(0x14);

const blobOf = (publicKey: string): Buffer => {
  const parsed = utils.parseKey(publicKey);
  if (parsed instanceof Error) throw parsed;
  const k = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!k) throw new Error("no key");
  return k.getPublicSSH();
};

interface Running {
  readonly port: number;
  readonly commands: string[];
  readonly stdins: string[];
  close(): Promise<void>;
}

const startServer = (mode: "answer" | "hang"): Promise<Running> =>
  new Promise((resolve) => {
    const commands: string[] = [];
    const stdins: string[] = [];
    const authorized = blobOf(clientKey.public);
    const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
      client.on("authentication", (ctx) => {
        if (
          ctx.method === "publickey" &&
          ctx.key.data.equals(authorized) &&
          (!ctx.signature || true)
        ) {
          return ctx.accept();
        }
        ctx.reject(["publickey"]);
      });
      client.on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("exec", (acceptExec, _reject, info) => {
            const stream = acceptExec();
            commands.push(info.command);
            let input = "";
            stream.on("data", (d: Buffer) => {
              input += d.toString("utf8");
            });
            stream.on("end", () => {
              stdins.push(input);
              if (mode === "hang") return;
              stream.write(fixtureText);
              stream.exit(0);
              stream.end();
            });
          });
        });
      });
      client.on("error", () => {});
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        port,
        commands,
        stdins,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });

const knownHosts = (port: number, publicKey: string) =>
  `[127.0.0.1]:${port} ssh-ed25519 ${blobOf(publicKey).toString("base64")}\n`;

const targetFor = (port: number, over: Partial<SshTargetConfig> = {}): SshTargetConfig => ({
  entity: "vm:9001",
  address: "127.0.0.1",
  port,
  user: "svc-hygiene",
  privateKey: clientKey.private,
  knownHostsPath: "/unused/known_hosts",
  sudo: false,
  ...over,
});

const collectWith = (cfg: SshTargetConfig, known: string, ms = 10_000): Promise<unknown> =>
  createSshHostFacts({ targets: [cfg], readFile: () => known })
    .collect({ entity: cfg.entity }, new Date(Date.now() + ms))
    .catch((e: unknown) => e);

let running: Running | undefined;
afterEach(async () => {
  await running?.close();
  running = undefined;
});

describe("fixed test keys", () => {
  it("parses each fixed key with ssh2 utils.parseKey", () => {
    for (const pair of [hostKey, otherHostKey, clientKey, strangerKey]) {
      const priv = utils.parseKey(pair.private);
      const pub = utils.parseKey(pair.public);
      expect(priv instanceof Error).toBe(false);
      expect(pub instanceof Error).toBe(false);
    }
  });
});

describe("ssh2 transport against a local server", () => {
  it("collects over a verified host key, running sh -s with the collector on stdin", async () => {
    running = await startServer("answer");
    const res = await collectWith(
      targetFor(running.port),
      knownHosts(running.port, hostKey.public),
    );
    expect(isHostFactsError(res)).toBe(false);
    expect((res as { entity: string }).entity).toBe("vm:9001");
    expect(running.commands).toEqual(["sh -s"]);
    expect(running.stdins).toEqual([COLLECTOR_SCRIPT]);
  });

  it("runs sudo -n on the installed path when the target says sudo", async () => {
    running = await startServer("answer");
    const res = await collectWith(
      targetFor(running.port, { sudo: true }),
      knownHosts(running.port, hostKey.public),
    );
    expect(isHostFactsError(res)).toBe(false);
    expect(running.commands).toEqual([`sudo -n ${COLLECTOR_PATH}`]);
    expect(running.stdins).toEqual([""]);
  });

  it("refuses a host whose key differs from the known-hosts entry and never runs a command", async () => {
    running = await startServer("answer");
    const res = await collectWith(
      targetFor(running.port),
      knownHosts(running.port, otherHostKey.public),
    );
    expect(isHostFactsError(res, "host-key-mismatch")).toBe(true);
    expect(running.commands).toEqual([]);
  });

  it("refuses a host with no known-hosts entry (no trust on first use)", async () => {
    running = await startServer("answer");
    const res = await collectWith(targetFor(running.port), "");
    expect(isHostFactsError(res, "host-key-mismatch")).toBe(true);
    expect(running.commands).toEqual([]);
  });

  it("maps a refused key to unauthorized", async () => {
    running = await startServer("answer");
    const res = await collectWith(
      targetFor(running.port, { privateKey: strangerKey.private }),
      knownHosts(running.port, hostKey.public),
    );
    expect(isHostFactsError(res, "unauthorized")).toBe(true);
    expect(String((res as Error).message)).not.toContain("PRIVATE");
  });

  it("maps a key that cannot be parsed to unauthorized, without echoing it", async () => {
    running = await startServer("answer");
    const res = await collectWith(
      targetFor(running.port, { privateKey: "not a key at all" }),
      knownHosts(running.port, hostKey.public),
    );
    expect(isHostFactsError(res, "unauthorized")).toBe(true);
    expect(String((res as Error).message)).not.toContain("not a key at all");
  });

  it("maps a closed port to unreachable", async () => {
    const probe: NetServer = createServer();
    const port = await new Promise<number>((r) =>
      probe.listen(0, "127.0.0.1", () => r((probe.address() as { port: number }).port)),
    );
    await new Promise<void>((r) => probe.close(() => r()));
    const res = await collectWith(targetFor(port), "");
    expect(isHostFactsError(res, "unreachable")).toBe(true);
  });

  it("maps a host that never finishes to timeout at the deadline", async () => {
    running = await startServer("hang");
    const started = Date.now();
    const res = await collectWith(
      targetFor(running.port),
      knownHosts(running.port, hostKey.public),
      800,
    );
    expect(isHostFactsError(res, "timeout")).toBe(true);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
