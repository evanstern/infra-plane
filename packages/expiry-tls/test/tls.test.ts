// Spec 065 T001: the tls adapter against local TLS servers whose certificates are generated at
// test time with openssl (the way the runtime-docker tests do). No network beyond 127.0.0.1.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type Server as NetServer, createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Server as TlsServer, createServer as tlsServer } from "node:tls";
import { expiryContract } from "@infra-plane/core/test/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTlsExpiry } from "../src/index.js";

const hasOpenssl = (() => {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const DAY = 86_400_000;
const soon = () => new Date(Date.now() + 5_000);
// openssl stamps certificates with the true wall clock, so a certificate's remaining life is
// measured against true time too, never against a shifted or pinned Date (docs/testing.md).
const trueNow = () => performance.timeOrigin + performance.now();

const ossl = (dir: string, ...args: string[]) =>
  execFileSync("openssl", args, { cwd: dir, stdio: "ignore" });

interface Pki {
  readonly selfSigned: { key: string; cert: string };
  /** Leaf valid 60 days, signed by an intermediate valid 5 days. */
  readonly chained: { key: string; cert: string };
}

const generate = (dir: string): Pki => {
  ossl(
    dir,
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "20",
    "-keyout",
    "self.key",
    "-out",
    "self.pem",
    "-subj",
    "/CN=self.example.internal",
  );
  ossl(
    dir,
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "365",
    "-keyout",
    "root.key",
    "-out",
    "root.pem",
    "-subj",
    "/CN=Example Root",
  );
  writeFileSync(join(dir, "ca.ext"), "basicConstraints=CA:TRUE\nkeyUsage=keyCertSign,cRLSign\n");
  ossl(
    dir,
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "int.key",
    "-out",
    "int.csr",
    "-subj",
    "/CN=Example Intermediate",
  );
  ossl(
    dir,
    "x509",
    "-req",
    "-in",
    "int.csr",
    "-CA",
    "root.pem",
    "-CAkey",
    "root.key",
    "-CAcreateserial",
    "-days",
    "5",
    "-extfile",
    "ca.ext",
    "-out",
    "int.pem",
  );
  ossl(
    dir,
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "leaf.key",
    "-out",
    "leaf.csr",
    "-subj",
    "/CN=chain.example.internal",
  );
  ossl(
    dir,
    "x509",
    "-req",
    "-in",
    "leaf.csr",
    "-CA",
    "int.pem",
    "-CAkey",
    "int.key",
    "-CAcreateserial",
    "-days",
    "60",
    "-out",
    "leaf.pem",
  );
  const r = (f: string) => readFileSync(join(dir, f), "utf8");
  return {
    selfSigned: { key: r("self.key"), cert: r("self.pem") },
    chained: { key: r("leaf.key"), cert: r("leaf.pem") + r("int.pem") },
  };
};

const listen = <T extends TlsServer | NetServer>(s: T): Promise<number> =>
  new Promise((resolve) => {
    s.listen(0, "127.0.0.1", () => resolve((s.address() as { port: number }).port));
  });
const close = (s: TlsServer | NetServer): Promise<void> => new Promise((r) => s.close(() => r()));

describe.skipIf(!hasOpenssl)("tls adapter", () => {
  let dir: string;
  let pki: Pki;
  let selfServer: TlsServer;
  let chainServer: TlsServer;
  let hangServer: NetServer;
  let selfPort = 0;
  let chainPort = 0;
  let hangPort = 0;
  const hung: { destroy(): void }[] = [];
  let deadPort = 0;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "expiry-tls-"));
    pki = generate(dir);
    selfServer = tlsServer(pki.selfSigned, (s) => s.end());
    chainServer = tlsServer(pki.chained, (s) => s.end());
    hangServer = netServer((s) => void hung.push(s));
    selfPort = await listen(selfServer);
    chainPort = await listen(chainServer);
    hangPort = await listen(hangServer);
    const dead = netServer();
    deadPort = await listen(dead);
    await close(dead);
  }, 60_000);

  afterAll(async () => {
    await Promise.all([close(selfServer), close(chainServer)]);
    for (const s of hung) s.destroy();
    await close(hangServer);
    rmSync(dir, { recursive: true, force: true });
  });

  const adapter = (targets: { host: string; port: number; entity?: string }[], timeoutMs = 3000) =>
    createTlsExpiry({ name: "tls-example", targets, timeoutMs, lookup: () => "127.0.0.1" });

  it("reads a valid certificate's notAfter, subject and issuer", async () => {
    const read = await adapter([
      { host: "self.example.internal", port: selfPort, entity: "vm:9001" },
    ]).read(soon());
    expect(read.errors).toEqual([]);
    const item = read.items[0];
    expect(item?.kind).toBe("certificate");
    expect(item?.id).toBe(`tls-example:certificate:self.example.internal:${selfPort}`);
    expect(item?.subject).toBe(`self.example.internal:${selfPort}`);
    expect(item?.entity).toBe("vm:9001");
    expect(item?.detail).toContain("CN=self.example.internal");
    const days = ((item?.notAfter.getTime() ?? 0) - trueNow()) / DAY;
    expect(days).toBeGreaterThan(19);
    expect(days).toBeLessThanOrEqual(20);
  });

  it("uses the soonest notAfter in the presented chain and says which certificate", async () => {
    const read = await adapter([{ host: "chain.example.internal", port: chainPort }]).read(soon());
    const item = read.items[0];
    const days = ((item?.notAfter.getTime() ?? 0) - trueNow()) / DAY;
    // The leaf is valid 60 days; the intermediate expires in 5.
    expect(days).toBeGreaterThan(4);
    expect(days).toBeLessThanOrEqual(5);
    expect(item?.detail).toContain("Example Intermediate");
    expect(item?.detail).toContain("expires first");
  });

  it("names a target that cannot be connected and still reads the others", async () => {
    const read = await adapter([
      { host: "dead.example.internal", port: deadPort },
      { host: "self.example.internal", port: selfPort },
    ]).read(soon());
    expect(read.items.map((i) => i.subject)).toEqual([`self.example.internal:${selfPort}`]);
    expect(read.errors).toEqual([
      { id: `tls-example:certificate:dead.example.internal:${deadPort}`, word: "unreachable" },
    ]);
  });

  it("times out a server that never answers the handshake", async () => {
    const t0 = Date.now();
    const read = await adapter([{ host: "hang.example.internal", port: hangPort }], 300).read(
      soon(),
    );
    expect(Date.now() - t0).toBeLessThan(2500);
    expect(read.items).toEqual([]);
    expect(read.errors[0]?.word).toBe("timeout");
  });

  it("reports a non-TLS server as invalid, not a crash", async () => {
    const plain = netServer((s) => {
      s.on("error", () => undefined);
      s.write("hello\r\n", () => s.destroy());
    });
    const port = await listen(plain);
    try {
      const read = await adapter([{ host: "plain.example.internal", port }]).read(soon());
      expect(read.errors[0]?.word).toMatch(/invalid|unreachable/);
    } finally {
      await close(plain);
    }
  });

  it("holds no key material in what it returns", async () => {
    const read = await adapter([{ host: "chain.example.internal", port: chainPort }]).read(soon());
    const text = JSON.stringify(read);
    expect(text).not.toContain("PRIVATE KEY");
    expect(text).not.toContain("BEGIN CERTIFICATE");
  });

  expiryContract("expiry-tls", async () => ({
    port: adapter([{ host: "self.example.internal", port: selfPort }]),
    fixtures: {
      item: {
        id: `tls-example:certificate:self.example.internal:${selfPort}`,
        kind: "certificate",
        subject: `self.example.internal:${selfPort}`,
      },
    },
    cleanup: async () => undefined,
  }));
});
