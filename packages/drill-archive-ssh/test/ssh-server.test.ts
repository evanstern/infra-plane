// Spec 082 T001: the adapter over the real ssh2 transport against an in-process server on loopback.
// The archive is streamed as the command's standard input, the host key is checked strictly, and
// the drill account's key authenticates. The server answers with the simulated drill host.
import { createHash } from "node:crypto";
import { isPortError } from "@infra-plane/core";
import { Server, utils } from "ssh2";
import { afterEach, describe, expect, it } from "vitest";
import { createArchiveSshDrillTarget } from "../src/index.js";
import { createSimHost } from "./fixtures/sim-host.js";
import { fixedEd25519Key } from "./support/fixed-keys.js";

const BASE = "/var/tmp/infra-plane-drills";
const hostKey = fixedEd25519Key(0x41);
const otherHostKey = fixedEd25519Key(0x42);
const clientKey = fixedEd25519Key(0x43);

const blobOf = (publicKey: string): Buffer => {
  const parsed = utils.parseKey(publicKey);
  if (parsed instanceof Error) throw parsed;
  const k = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!k) throw new Error("no key");
  return k.getPublicSSH();
};

const PAYLOAD = Buffer.alloc(300_000, "abcdefghij");
const SHA = createHash("sha256").update(PAYLOAD).digest("hex");

const start = (): Promise<{
  port: number;
  host: ReturnType<typeof createSimHost>;
  close(): Promise<void>;
}> =>
  new Promise((resolve) => {
    const host = createSimHost({
      base: BASE,
      listing: "-rw-r--r-- app/app 3 2026-12-01 10:00 data/db.sqlite",
      tree: { "data/db.sqlite": "x" },
    });
    const authorized = blobOf(clientKey.public);
    const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
      client.on("authentication", (ctx) =>
        ctx.method === "publickey" && ctx.key.data.equals(authorized)
          ? ctx.accept()
          : ctx.reject(["publickey"]),
      );
      client.on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("exec", (acceptExec, _r, info) => {
            const stream = acceptExec();
            const chunks: Buffer[] = [];
            stream.on("data", (d: Buffer) => chunks.push(d));
            stream.on("end", () => {
              const r = host.run(info.command, Buffer.concat(chunks));
              stream.write(r.stdout);
              stream.stderr.write(r.stderr);
              stream.exit(r.code);
              stream.end();
            });
          });
        });
      });
      client.on("error", () => {});
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: typeof addr === "object" && addr ? addr.port : 0,
        host,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });

const adapter = (port: number, known: string) =>
  createArchiveSshDrillTarget({
    host: "vm:9001",
    base: BASE,
    hosts: [
      {
        entity: "vm:9001",
        address: "127.0.0.1",
        port,
        user: "ip-drill",
        privateKey: clientKey.private,
        knownHosts: [known],
      },
    ],
    archives: {
      describe: async () => ({ sizeBytes: PAYLOAD.length, sha256: SHA }),
      open: async function* () {
        for (let i = 0; i < PAYLOAD.length; i += 65_536) yield PAYLOAD.subarray(i, i + 65_536);
      },
    },
  });
const knownFor = (port: number, publicKey: string) =>
  `[127.0.0.1]:${port} ssh-ed25519 ${blobOf(publicKey).toString("base64")}`;
const BACKUP = {
  kind: "archive",
  id: "photos/a.tar.gz",
  service: "photos",
  file: "a.tar.gz",
  sizeBytes: PAYLOAD.length,
  sha256: SHA,
} as const;

let running: Awaited<ReturnType<typeof start>> | undefined;
afterEach(async () => {
  await running?.close();
  running = undefined;
});

describe("the real ssh2 transport", () => {
  // Several real ssh2 sessions (key exchange each): about 4.5 s on a CI runner, so the default 5 s
  // limit failed under load. The limit is for this test only.
  it("streams the archive on standard input, so the host hashes what it received", async () => {
    running = await start();
    const port = adapter(running.port, knownFor(running.port, hostKey.public));
    const t = await port.prepare(BACKUP, { planId: "plan-s1" });
    const [unpack] = await port.probe(t, [{ kind: "unpack" }], new Date(Date.now() + 30_000));
    expect(unpack?.status).toBe("passed");
    expect(running.host.folders.get("drill-plan-s1")?.get("a.tar.gz")?.length).toBe(PAYLOAD.length);
    await port.teardown(t);
    expect(running.host.folders.size).toBe(0);
  }, 20_000);

  it("refuses a host whose key is not the known one, and runs nothing", async () => {
    running = await start();
    const port = adapter(running.port, knownFor(running.port, otherHostKey.public));
    const err = await port.prepare(BACKUP, { planId: "plan-s2" }).catch((e: unknown) => e);
    expect(isPortError(err)).toBe(true);
    expect(running.host.commands).toEqual([]);
  });
});
