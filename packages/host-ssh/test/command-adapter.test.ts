// Spec 119 T-: the SSH host-command adapter. It logs in as the runbook account and runs one command
// line, `/bin/sh -c '<command>'`, with the text quoted as one word. Host keys are strict, the key
// text never reaches an error, and the transport is injected (the real one is exercised against a
// loopback server below).
import { randomBytes } from "node:crypto";
import { HostFactsError, isHostCommandError } from "@infra-plane/core";
import { hostCommandContract } from "@infra-plane/core/test/contract";
import { Server, utils } from "ssh2";
import { describe, expect, it } from "vitest";
import {
  commandLineOf,
  createSshHostCommand,
  type ExecRequest,
  type SshCommandTargetConfig,
  type SshExec,
  shellQuote,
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

const build = (
  cfg: SshCommandTargetConfig | SshCommandTargetConfig[],
  exec: SshExec,
  clock: () => Date = () => NOW,
) =>
  createSshHostCommand({
    targets: Array.isArray(cfg) ? cfg : [cfg],
    clock,
    exec,
    readFile: () => "known",
  });

const answer =
  (code: number | null, stdout = "out\n", stderr = ""): SshExec =>
  async () => ({ stdout, stderr, code });

const wordOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return isHostCommandError(e) ? e.word : "other";
  }
  return "none";
};

hostCommandContract("host-ssh (injected transport)", async () => ({
  port: build(
    [target(), target({ entity: "vm:9002", address: "host-b.example.internal" })],
    async (req) => {
      if (req.address.startsWith("host-b")) throw new HostFactsError("unreachable", "no route");
      if (req.command.includes("loud")) {
        return { stdout: "x".repeat(60_000), stderr: "", code: 0, truncated: true };
      }
      return { stdout: "ok\n", stderr: "", code: req.command.includes("false") ? 3 : 0 };
    },
    () => new Date(),
  ),
  good: { entity: "vm:9001" },
  okCommand: "uptime",
  failCommand: { command: "false", exitCode: 3 },
  loudCommand: "loud",
  failing: { target: { entity: "vm:9002" }, word: "unreachable" },
  cleanup: async () => {},
}));

describe("ssh host-command adapter", () => {
  it("sends one command line, as the runbook account, with the text quoted as one word", async () => {
    const seen: ExecRequest[] = [];
    const port = build(target(), async (req) => {
      seen.push(req);
      return { stdout: "hello\n", stderr: "", code: 0 };
    });
    const text = "echo 'a b'; echo \"$HOME\"";
    const r = await port.run({ entity: "vm:9001" }, { command: text, timeoutMs: 5000 }, later());
    expect(r).toMatchObject({ exitCode: 0, stdout: "hello\n", truncated: false });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      command: `/bin/sh -c ${shellQuote(text)}`,
      stdin: null,
      user: "svc-runbook",
      address: "host-a.example.internal",
      port: 22,
    });
    expect(seen[0]?.command).toBe(`/bin/sh -c 'echo '\\''a b'\\''; echo "$HOME"'`);
    expect(commandLineOf("id")).toBe("/bin/sh -c 'id'");
  });

  it("returns a non-zero exit and output on both streams as a result", async () => {
    const r = await build(target(), answer(2, "partial\n", "boom\n")).run(
      { entity: "vm:9001" },
      { command: "make", timeoutMs: 5000 },
      later(),
    );
    expect(r).toMatchObject({ exitCode: 2, stdout: "partial\n", stderr: "boom\n" });
  });

  it("reports a signal-ended command as exit -1, and cuts output at 50,000 characters", async () => {
    const r = await build(target(), answer(null, "y".repeat(70_000))).run(
      { entity: "vm:9001" },
      { command: "yes", timeoutMs: 5000 },
      later(),
    );
    expect(r.exitCode).toBe(-1);
    expect(r.stdout).toHaveLength(50_000);
    expect(r.truncated).toBe(true);
  });

  it("limits the transport deadline to the command's own timeout", async () => {
    let deadline: Date | null = null;
    const port = build(target(), async (req) => {
      deadline = req.deadline;
      return { stdout: "", stderr: "", code: 0 };
    });
    await port.run({ entity: "vm:9001" }, { command: "sleep 1", timeoutMs: 5000 }, later());
    expect(deadline).toEqual(new Date(NOW.getTime() + 5000));
  });

  it("refuses hostile or malformed requests before the transport sees them", async () => {
    let calls = 0;
    const port = build(target(), async () => {
      calls++;
      return { stdout: "", stderr: "", code: 0 };
    });
    for (const bad of ["", "   ", "a\0b", undefined, null, 42]) {
      expect(
        await wordOf(
          port.run({ entity: "vm:9001" }, { command: bad as never, timeoutMs: 1000 }, later()),
        ),
      ).toBe("unsupported");
    }
    for (const t of [0, -5, Number.NaN, "10" as never]) {
      expect(
        await wordOf(port.run({ entity: "vm:9001" }, { command: "id", timeoutMs: t }, later())),
      ).toBe("unsupported");
    }
    expect(calls).toBe(0);
  });

  it("has run, targets and kind, lists the account's user and no key", () => {
    const port = build(target(), answer(0));
    expect(Object.keys(port).sort()).toEqual(["kind", "run", "targets"]);
    expect(port.targets()).toEqual([{ entity: "vm:9001", account: "svc-runbook" }]);
    expect(JSON.stringify(port.targets())).not.toContain(KEY_BODY);
  });

  it("maps a transport failure to its word and never leaks the key", async () => {
    for (const word of ["unreachable", "unauthorized", "host-key-mismatch", "timeout"] as const) {
      const port = build(target(), async () => {
        throw new HostFactsError(word, `${KEY} detail`);
      });
      const err = await port
        .run({ entity: "vm:9001" }, { command: "id", timeoutMs: 1000 }, later())
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(isHostCommandError(err, word)).toBe(true);
      expect(String((err as Error).message)).not.toContain(KEY_BODY);
    }
  });

  it("an unreadable key is unauthorized, naming the variable and nothing else", async () => {
    const port = build(
      target({
        privateKey: () => {
          throw new Error(`secret ${KEY_BODY}`);
        },
      }),
      answer(0),
    );
    const err = await port
      .run({ entity: "vm:9001" }, { command: "id", timeoutMs: 1000 }, later())
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(isHostCommandError(err, "unauthorized")).toBe(true);
    expect((err as Error).message).not.toContain(KEY_BODY);
  });
});

// ---- the real transport, against an in-process server on loopback ----------------------------

const hostKey = fixedEd25519Key(0x31);
const clientKey = fixedEd25519Key(0x32);
const blobOf = (publicKey: string): Buffer => {
  const parsed = utils.parseKey(publicKey);
  if (parsed instanceof Error) throw parsed;
  const k = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!k) throw new Error("no key");
  return k.getPublicSSH();
};

describe("ssh host-command adapter over the ssh2 transport", () => {
  it("runs the quoted line, returns the exit code, and keeps a flood to the cap", async () => {
    const commands: string[] = [];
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
            // 1 MiB on stdout (past the cap) and a line on stderr, then exit 7.
            stream.write("z".repeat(1024 * 1024));
            stream.stderr.write("bad\n");
            stream.exit(7);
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
      const adapter = createSshHostCommand({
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
      });
      const r = await adapter.run(
        { entity: "vm:9001" },
        { command: "flood; echo 'x'", timeoutMs: 10_000 },
        new Date(Date.now() + 15_000),
      );
      expect(commands).toEqual([`/bin/sh -c 'flood; echo '\\''x'\\'''`]);
      expect(r.exitCode).toBe(7);
      expect(r.stdout).toHaveLength(50_000);
      expect(r.stderr).toBe("bad\n");
      expect(r.truncated).toBe(true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
