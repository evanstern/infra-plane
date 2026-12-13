// Spec 111 T002 (SC1): the command certificate renewal adapter. Argv goes out as given (each word
// quoted, no shell expansion), reload runs only after renew exits 0, a command has a time budget,
// output is capped and redacted. Run against the shared contract suite over an injected transport,
// and against an in-process SSH server on loopback.
import { randomBytes } from "node:crypto";
import { type CertRenewalEntry, HostFactsError, isPortError } from "@infra-plane/core";
import { certRenewalContract } from "@infra-plane/core/test/contract";
import { Server, utils } from "ssh2";
import { describe, expect, it } from "vitest";
import {
  createCommandCertRenewal,
  createSshHostCommand,
  type ExecRequest,
  type SshCommandTargetConfig,
  type SshExec,
} from "../src/index.js";
import { fixedEd25519Key } from "./support/fixed-keys.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const later = () => new Date(NOW.getTime() + 60_000);
const KEY_BODY = randomBytes(24).toString("base64");
const KEY = `${["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" ")}\n${KEY_BODY}\n${["-----END", "OPENSSH PRIVATE KEY-----"].join(" ")}\n`;

const target = (over: Partial<SshCommandTargetConfig> = {}): SshCommandTargetConfig => ({
  entity: "vm:9001",
  address: "host-a.example.internal",
  port: 22,
  user: "svc-runbook",
  privateKey: KEY,
  knownHostsPath: "/etc/infra-plane/hygiene-known-hosts",
  ...over,
});

const entry = (id: string, over: Partial<CertRenewalEntry> = {}): CertRenewalEntry => ({
  id,
  item: `demo:certificate:${id}.example.internal:443`,
  host: "vm:9001",
  account: "runbook",
  renew: ["certbot", "renew", "--cert-name", `${id}.example.internal`],
  reload: ["systemctl", "reload", "nginx"],
  ...over,
});

const build = (
  entries: CertRenewalEntry[],
  exec: SshExec,
  cfgs: SshCommandTargetConfig[] = [target()],
) =>
  createCommandCertRenewal({
    entries,
    clock: () => NOW,
    hostCommand: createSshHostCommand({
      targets: cfgs,
      clock: () => NOW,
      exec,
      readFile: () => "known",
    }),
  });

describe("command cert renewal over an injected transport", () => {
  it("sends each argv word quoted, as given, and reload only after renew exits 0", async () => {
    const lines: string[] = [];
    const port = build(
      [entry("a", { renew: ["tool", "it's $HOME; rm -rf *", "x y"] })],
      async (req) => {
        lines.push(req.command);
        return { stdout: "done\n", stderr: "", code: 0 };
      },
    );
    const r = await port.renew("a", later());
    expect(lines).toEqual([
      `/bin/sh -c ''\\''tool'\\'' '\\''it'\\''\\'\\'''\\''s $HOME; rm -rf *'\\'' '\\''x y'\\'''`,
      `/bin/sh -c ''\\''systemctl'\\'' '\\''reload'\\'' '\\''nginx'\\'''`,
    ]);
    expect(r.steps.map((s) => [s.name, s.exitCode])).toEqual([
      ["renew", 0],
      ["reload", 0],
    ]);
  });

  it("does not run reload when renew exits non-zero", async () => {
    const lines: string[] = [];
    const port = build([entry("a")], async (req) => {
      lines.push(req.command);
      return { stdout: "", stderr: "no\n", code: 2 };
    });
    const r = await port.renew("a", later());
    expect(lines).toHaveLength(1);
    expect(r.steps).toEqual([{ name: "renew", exitCode: 2, outputTail: "no\n" }]);
  });

  it("reports a failing reload as a result", async () => {
    const port = build([entry("a")], async (req) => ({
      stdout: "",
      stderr: "",
      code: req.command.includes("reload") ? 1 : 0,
    }));
    const r = await port.renew("a", later());
    expect(r.steps.map((s) => s.exitCode)).toEqual([0, 1]);
  });

  it("gives each command the entry's time budget (default 120 s)", async () => {
    const seen: ExecRequest[] = [];
    const exec: SshExec = async (req) => {
      seen.push(req);
      return { stdout: "", stderr: "", code: 0 };
    };
    await build([entry("a", { timeoutSec: 30 }), entry("b", { item: "i2" })], exec).renew(
      "a",
      new Date(NOW.getTime() + 600_000),
    );
    expect(seen[0]?.deadline.getTime()).toBe(NOW.getTime() + 30_000);
    seen.length = 0;
    await build([entry("b")], exec).renew("b", new Date(NOW.getTime() + 600_000));
    expect(seen[0]?.deadline.getTime()).toBe(NOW.getTime() + 120_000);
  });

  it("maps a transport timeout to Unreachable and never leaks the key", async () => {
    const port = build([entry("a")], async () => {
      throw new HostFactsError("timeout", `${KEY} detail`);
    });
    const err = await port.renew("a", later()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isPortError(err, "Unreachable")).toBe(true);
    expect(String((err as Error).message)).toMatch(/timed out/);
    expect(String((err as Error).message)).not.toContain(KEY_BODY);
  });

  it("maps a refused key to Forbidden", async () => {
    const port = build([entry("a")], async () => {
      throw new HostFactsError("unauthorized", "no");
    });
    await expect(port.renew("a", later())).rejects.toSatisfy((e) => isPortError(e, "Forbidden"));
  });

  it("caps the tail at 2 KB (the end is kept) and redacts secret shapes", async () => {
    const secret = `password=${randomBytes(9).toString("hex")}`;
    const port = build([entry("a")], async () => ({
      stdout: `${"y".repeat(5_000)}\n${secret}\nlast line\n`,
      stderr: "",
      code: 0,
    }));
    const r = await port.renew("a", later());
    const tail = r.steps[0]?.outputTail ?? "";
    expect(tail.length).toBeLessThanOrEqual(2048);
    expect(tail).toContain("last line");
    expect(tail).not.toContain(secret);
  });

  it("fails with NotFound when the host has no runbook account in host access", async () => {
    const port = build([entry("a", { host: "vm:9777" })], async () => ({
      stdout: "",
      stderr: "",
      code: 0,
    }));
    await expect(port.preview("a")).rejects.toSatisfy((e) => isPortError(e, "NotFound"));
    await expect(port.renew("a", later())).rejects.toSatisfy((e) => isPortError(e, "NotFound"));
  });
});

certRenewalContract("host-ssh command (injected transport)", async () => ({
  port: createCommandCertRenewal({
    entries: [entry("good"), entry("bad-renew"), entry("loud"), entry("down", { host: "vm:9002" })],
    hostCommand: createSshHostCommand({
      targets: [target(), target({ entity: "vm:9002", address: "host-b.example.internal" })],
      exec: async (req) => {
        if (req.address.startsWith("host-b")) throw new HostFactsError("unreachable", "no route");
        if (req.command.includes("bad-renew")) return { stdout: "", stderr: "", code: 5 };
        if (req.command.includes("loud.example")) {
          return { stdout: "x".repeat(60_000), stderr: "", code: 0 };
        }
        return { stdout: "ok\n", stderr: "", code: 0 };
      },
      readFile: () => "known",
    }),
  }),
  good: { id: "good", reload: true },
  failingRenew: { id: "bad-renew", exitCode: 5 },
  loud: "loud",
  unreachable: "down",
  cleanup: async () => {},
}));

// ---- the real transport, against an in-process server on loopback ----------------------------

const hostKey = fixedEd25519Key(0x41);
const clientKey = fixedEd25519Key(0x42);
const blobOf = (publicKey: string): Buffer => {
  const parsed = utils.parseKey(publicKey);
  if (parsed instanceof Error) throw parsed;
  const k = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!k) throw new Error("no key");
  return k.getPublicSSH();
};

describe("command cert renewal over the ssh2 transport", () => {
  it("runs renew then reload on a local SSH server and stops when renew fails", async () => {
    const commands: string[] = [];
    let renewCode = 0;
    const authorized = blobOf(clientKey.public);
    const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
      client.on("authentication", (ctx) => {
        if (ctx.method === "publickey" && ctx.key.data.equals(authorized)) return ctx.accept();
        ctx.reject(["publickey"]);
      });
      client.on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("exec", (acceptExec, _reject, info) => {
            const stream = acceptExec();
            commands.push(info.command);
            stream.write("out\n");
            stream.exit(info.command.includes("certbot") ? renewCode : 0);
            stream.end();
          });
        });
      });
      client.on("error", () => {});
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        resolve(typeof addr === "object" && addr ? addr.port : 0);
      });
    });
    try {
      const renewal = createCommandCertRenewal({
        entries: [entry("a")],
        hostCommand: createSshHostCommand({
          targets: [
            target({
              address: "127.0.0.1",
              port,
              privateKey: clientKey.private,
              knownHostsPath: undefined,
              knownHosts: [
                `[127.0.0.1]:${port} ssh-ed25519 ${blobOf(hostKey.public).toString("base64")}`,
              ],
            }),
          ],
        }),
      });
      const deadline = new Date(Date.now() + 20_000);
      const ok = await renewal.renew("a", deadline);
      expect(ok.steps.map((s) => s.name)).toEqual(["renew", "reload"]);
      expect(commands).toHaveLength(2);
      expect(commands[0]).toContain("'certbot'");
      expect(commands[1]).toContain("'systemctl'");
      commands.length = 0;
      renewCode = 4;
      const failed = await renewal.renew("a", deadline);
      expect(failed.steps).toEqual([{ name: "renew", exitCode: 4, outputTail: "out\n" }]);
      expect(commands).toHaveLength(1);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
