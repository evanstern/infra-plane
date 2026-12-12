// Spec 063 T001: the SSH patch adapter. It logs in as the patch account and runs one command:
// `sudo -n /usr/local/libexec/infra-plane-patch <all|security>`. A test proves it can send no
// other. Host keys are strict, the key text never reaches an error, and the transport is injected.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HostFactsError, isHostActionsError } from "@infra-plane/core";
import { hostActionsContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import {
  createSshHostActions,
  type ExecRequest,
  PATCH_PATH,
  type SshExec,
  type SshPatchTargetConfig,
} from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string) => readFileSync(join(dir, name), "utf8");
const NOW = new Date("2026-12-12T10:00:00.000Z");
const later = () => new Date(NOW.getTime() + 60_000);
const KEY_BODY = randomBytes(24).toString("base64");
const KEY = `${["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" ")}\n${KEY_BODY}\n${["-----END", "OPENSSH PRIVATE KEY-----"].join(" ")}\n`;

const target = (over: Partial<SshPatchTargetConfig> = {}): SshPatchTargetConfig => ({
  entity: "vm:9001",
  address: "host-a.example.internal",
  port: 22,
  user: "svc-patch",
  privateKey: KEY,
  knownHostsPath: "/etc/infra-plane/hygiene-known-hosts",
  ...over,
});

const build = (cfg: SshPatchTargetConfig, exec: SshExec, known = "known") =>
  createSshHostActions({ targets: [cfg], clock: () => NOW, exec, readFile: () => known });

const ok =
  (name = "patch-apt-ok.txt"): SshExec =>
  async () => ({
    stdout: fixture(name),
    stderr: "",
    code: 0,
  });

const wordOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return isHostActionsError(e) ? e.word : "other";
  }
  return "none";
};

describe("ssh patch adapter", () => {
  it("runs exactly sudo -n <patch script> <scope>, as the patch user, with no stdin", async () => {
    const seen: ExecRequest[] = [];
    const port = build(target(), async (req) => {
      seen.push(req);
      return { stdout: fixture("patch-apt-ok.txt"), stderr: "", code: 0 };
    });
    const r = await port.patch({ entity: "vm:9001" }, { scope: "security" }, later());
    expect(r).toMatchObject({ outcome: "succeeded", changedCount: 3, rebootRequired: false });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      command: `sudo -n ${PATCH_PATH} security`,
      stdin: null,
      user: "svc-patch",
      address: "host-a.example.internal",
      port: 22,
    });
    expect(PATCH_PATH).toBe("/usr/local/libexec/infra-plane-patch");
  });

  it("can send no other command: only the two fixed strings, whatever it is asked", async () => {
    const commands = new Set<string>();
    const stdin = new Set<string | null>();
    const port = build(target(), async (req) => {
      commands.add(req.command);
      stdin.add(req.stdin);
      return { stdout: fixture("patch-dnf-ok.txt"), stderr: "", code: 0 };
    });
    for (const scope of ["all", "security"] as const) {
      await port.patch({ entity: "vm:9001" }, { scope }, later());
    }
    // Hostile scopes never reach the transport.
    for (const scope of [
      "all; rm -rf /",
      "security\nid",
      "$(reboot)",
      "",
      "ALL",
      "all ",
      undefined,
      null,
      42,
    ]) {
      expect(await wordOf(port.patch({ entity: "vm:9001" }, { scope } as never, later()))).toBe(
        "unsupported",
      );
    }
    expect([...commands].sort()).toEqual([
      `sudo -n ${PATCH_PATH} all`,
      `sudo -n ${PATCH_PATH} security`,
    ]);
    expect([...stdin]).toEqual([null]);
  });

  it("has no operation but patch, and lists only the targets it was given", () => {
    const port = build(target(), ok());
    expect(Object.keys(port).sort()).toEqual(["capabilities", "kind", "patch", "targets"]);
    expect(port.kind).toBe("ssh");
    expect(port.capabilities()).toEqual({ actions: ["patch"], scopes: ["all", "security"] });
    expect(port.targets()).toEqual([{ entity: "vm:9001" }]);
  });

  it("parses a partial failure as a failed result, not an error", async () => {
    const port = build(target(), ok("patch-apt-partial.txt"));
    const r = await port.patch({ entity: "vm:9001" }, { scope: "all" }, later());
    expect(r).toMatchObject({ outcome: "failed", exitStatus: 100 });
    expect(r.changed.map((c) => c.name)).toEqual(["curl"]);
  });

  it("parses reboot required on apt and dnf", async () => {
    for (const name of ["patch-apt-reboot.txt", "patch-dnf-reboot.txt"]) {
      const r = await build(target(), ok(name)).patch(
        { entity: "vm:9001" },
        { scope: "all" },
        later(),
      );
      expect(r.rebootRequired).toBe(true);
    }
  });

  it("hands the transport a strict host-key check that reads the known-hosts file", async () => {
    let status = "";
    const hostBlob = Buffer.from("blob");
    const known = `host-a.example.internal ssh-ed25519 ${hostBlob.toString("base64")}\n`;
    const port = createSshHostActions({
      targets: [target()],
      clock: () => NOW,
      readFile: () => known,
      exec: async (req) => {
        status = `${req.checkHostKey(hostBlob)}/${req.checkHostKey(Buffer.from("other"))}`;
        return { stdout: fixture("patch-apt-ok.txt"), stderr: "", code: 0 };
      },
    });
    await port.patch({ entity: "vm:9001" }, { scope: "all" }, later());
    expect(status).toBe("match/mismatch");
  });

  it("a known-hosts file that cannot be read refuses the host, and nothing connects", async () => {
    let connected = false;
    const port = createSshHostActions({
      targets: [target()],
      clock: () => NOW,
      readFile: () => {
        throw new Error("EACCES");
      },
      exec: async () => {
        connected = true;
        return { stdout: "", stderr: "", code: 0 };
      },
    });
    expect(await wordOf(port.patch({ entity: "vm:9001" }, { scope: "all" }, later()))).toBe(
      "host-key-mismatch",
    );
    expect(connected).toBe(false);
  });

  it("a host key mismatch from the transport stays host-key-mismatch and is never retried", async () => {
    let calls = 0;
    const port = build(target(), async () => {
      calls++;
      throw new HostFactsError("host-key-mismatch", "the host key does not match");
    });
    expect(await wordOf(port.patch({ entity: "vm:9001" }, { scope: "all" }, later()))).toBe(
      "host-key-mismatch",
    );
    expect(calls).toBe(1);
  });

  it("maps every transport word, and the message never carries the key", async () => {
    for (const word of ["unreachable", "unauthorized", "host-key-mismatch", "timeout"] as const) {
      const port = build(target(), async () => {
        throw new HostFactsError(word, "refused");
      });
      const err = await port
        .patch({ entity: "vm:9001" }, { scope: "all" }, later())
        .catch((e: unknown) => e);
      expect(isHostActionsError(err, word)).toBe(true);
      expect(String((err as Error).message) + String((err as Error).stack)).not.toContain(KEY_BODY);
    }
  });

  it("maps a sudo refusal to unauthorized, a missing script and bad output to unsupported", async () => {
    const refused = build(target(), async () => ({
      stdout: "",
      stderr: "sudo: a password is required",
      code: 1,
    }));
    expect(await wordOf(refused.patch({ entity: "vm:9001" }, { scope: "all" }, later()))).toBe(
      "unauthorized",
    );
    const missing = build(target(), async () => ({
      stdout: "",
      stderr: `sudo: ${PATCH_PATH}: command not found`,
      code: 1,
    }));
    const err = await missing
      .patch({ entity: "vm:9001" }, { scope: "all" }, later())
      .catch((e: unknown) => e);
    expect(isHostActionsError(err, "unsupported")).toBe(true);
    expect((err as Error).message).toContain(PATCH_PATH);
    const garbage = build(target(), async () => ({
      stdout: fixture("garbage.txt"),
      stderr: "",
      code: 0,
    }));
    expect(await wordOf(garbage.patch({ entity: "vm:9001" }, { scope: "all" }, later()))).toBe(
      "unsupported",
    );
  });

  it("a passed deadline is a timeout and nothing connects; an unconfigured target is unsupported", async () => {
    let connected = false;
    const port = build(target(), async () => {
      connected = true;
      return { stdout: "", stderr: "", code: 0 };
    });
    expect(
      await wordOf(
        port.patch({ entity: "vm:9001" }, { scope: "all" }, new Date(NOW.getTime() - 1)),
      ),
    ).toBe("timeout");
    expect(await wordOf(port.patch({ entity: "vm:1" }, { scope: "all" }, later()))).toBe(
      "unsupported",
    );
    expect(connected).toBe(false);
  });

  it("redacts secret-looking text in the output lines it returns", async () => {
    const secret = ["pass", "word=", "z".repeat(10)].join("");
    const port = build(target(), async () => ({
      stdout: fixture("patch-apt-ok.txt").replace("L Reading package lists...", `L ${secret}`),
      stderr: "",
      code: 0,
    }));
    const r = await port.patch({ entity: "vm:9001" }, { scope: "all" }, later());
    expect(JSON.stringify(r)).not.toContain(secret);
  });

  it("the target list and results carry no credential, address or key", async () => {
    const port = build(target(), ok());
    const text = JSON.stringify([
      port.targets(),
      await port.patch({ entity: "vm:9001" }, { scope: "all" }, later()),
    ]);
    for (const needle of [KEY_BODY, "known_hosts", "host-a.example.internal", "svc-patch"]) {
      expect(text).not.toContain(needle);
    }
  });
});

hostActionsContract("host-ssh (recorded outputs)", async () => ({
  port: createSshHostActions({
    targets: [target()],
    exec: async () => ({ stdout: fixture("patch-apt-ok.txt"), stderr: "", code: 0 }),
    readFile: () => "known",
  }),
  good: { entity: "vm:9001" },
  cleanup: async () => {},
}));

hostActionsContract("host-ssh (transport failure)", async () => ({
  port: createSshHostActions({
    targets: [target(), target({ entity: "vm:9004", address: "host-d.example.internal" })],
    exec: async (req) => {
      if (req.address === "host-d.example.internal") {
        throw new HostFactsError("unreachable", "the host could not be reached");
      }
      return { stdout: fixture("patch-apt-ok.txt"), stderr: "", code: 0 };
    },
    readFile: () => "known",
  }),
  good: { entity: "vm:9001" },
  failing: { target: { entity: "vm:9004" }, word: "unreachable" },
  cleanup: async () => {},
}));
