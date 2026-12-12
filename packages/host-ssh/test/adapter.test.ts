import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hostFactsSchema } from "@infra-plane/contracts";
import { HostFactsError, isHostFactsError } from "@infra-plane/core";
import { hostFactsContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import {
  COLLECTOR_PATH,
  COLLECTOR_SCRIPT,
  createSshHostFacts,
  type ExecRequest,
  resolveIdentity,
  type SshExec,
  type SshTargetConfig,
} from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string) => readFileSync(join(dir, name), "utf8");
const NOW = new Date("2026-12-12T10:00:00.000Z");
const later = () => new Date(NOW.getTime() + 60_000);
const KEY_BODY = randomBytes(24).toString("base64");
const KEY = `${["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" ")}\n${KEY_BODY}\n${["-----END", "OPENSSH PRIVATE KEY-----"].join(" ")}\n`;
const KNOWN = "known-hosts-content";

const target = (over: Partial<SshTargetConfig> = {}): SshTargetConfig => ({
  entity: "vm:9001",
  address: "host-a.example.internal",
  port: 22,
  user: "svc-hygiene",
  privateKey: KEY,
  knownHostsPath: "/etc/infra-plane/known_hosts",
  sudo: false,
  ...over,
});

const build = (cfg: SshTargetConfig, exec: SshExec) =>
  createSshHostFacts({ targets: [cfg], clock: () => NOW, exec, readFile: () => KNOWN });

describe("ssh host-facts adapter", () => {
  it("without sudo pipes the collector to sh -s and parses the output", async () => {
    const seen: ExecRequest[] = [];
    const port = build(target(), async (req) => {
      seen.push(req);
      return { stdout: fixture("apt-nosudo.txt"), stderr: "", code: 0 };
    });
    const facts = await port.collect({ entity: "vm:9001" }, later());
    expect(hostFactsSchema.parse(facts).entity).toBe("vm:9001");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      command: "sh -s",
      stdin: COLLECTOR_SCRIPT,
      address: "host-a.example.internal",
      user: "svc-hygiene",
    });
  });

  it("with sudo runs only the installed collector under sudo -n, with no stdin", async () => {
    const seen: ExecRequest[] = [];
    const port = build(target({ sudo: true }), async (req) => {
      seen.push(req);
      return { stdout: fixture("apt-sudo.txt"), stderr: "", code: 0 };
    });
    const facts = await port.collect({ entity: "vm:9001" }, later());
    expect(facts.accounts?.[1]?.passwordSet).toBe(true);
    expect(seen[0]?.command).toBe(`sudo -n ${COLLECTOR_PATH}`);
    expect(seen[0]?.stdin).toBeNull();
  });

  it("only ever runs one of those two commands", async () => {
    const commands = new Set<string>();
    for (const sudo of [false, true]) {
      const port = build(target({ sudo }), async (req) => {
        commands.add(req.command);
        return { stdout: fixture("dnf-sudo.txt"), stderr: "", code: 0 };
      });
      await port.collect({ entity: "vm:9001" }, later());
    }
    expect([...commands].sort()).toEqual([`sudo -n ${COLLECTOR_PATH}`, "sh -s"].sort());
  });

  it("hands the transport a host-key check that reads the known-hosts file", async () => {
    let status = "";
    const hostBlob = Buffer.from("blob");
    const known = `host-a.example.internal ssh-ed25519 ${hostBlob.toString("base64")}\n`;
    const port = createSshHostFacts({
      targets: [target()],
      clock: () => NOW,
      readFile: () => known,
      exec: async (req) => {
        status = `${req.checkHostKey(hostBlob)}/${req.checkHostKey(Buffer.from("other"))}`;
        return { stdout: fixture("apt-nosudo.txt"), stderr: "", code: 0 };
      },
    });
    await port.collect({ entity: "vm:9001" }, later());
    expect(status).toBe("match/mismatch");
  });

  it("a known-hosts file that cannot be read refuses the host", async () => {
    const port = createSshHostFacts({
      targets: [target()],
      clock: () => NOW,
      readFile: () => {
        throw new Error("EACCES");
      },
      exec: async () => {
        throw new Error("must not connect");
      },
    });
    const err = await port.collect({ entity: "vm:9001" }, later()).catch((e: unknown) => e);
    expect(isHostFactsError(err, "host-key-mismatch")).toBe(true);
  });

  it("a passed deadline is a timeout and nothing connects", async () => {
    let connected = false;
    const port = build(target(), async () => {
      connected = true;
      return { stdout: "", stderr: "", code: 0 };
    });
    const err = await port
      .collect({ entity: "vm:9001" }, new Date(NOW.getTime() - 1))
      .catch((e: unknown) => e);
    expect(isHostFactsError(err, "timeout")).toBe(true);
    expect(connected).toBe(false);
  });

  it("output that is not the collector's is unsupported; a sudo refusal is unauthorized", async () => {
    const garbage = build(target(), async () => ({
      stdout: fixture("garbage.txt"),
      stderr: "",
      code: 127,
    }));
    expect(
      isHostFactsError(
        await garbage.collect({ entity: "vm:9001" }, later()).catch((e: unknown) => e),
        "unsupported",
      ),
    ).toBe(true);

    const refused = build(target({ sudo: true }), async () => ({
      stdout: "",
      stderr: "sudo: a password is required",
      code: 1,
    }));
    expect(
      isHostFactsError(
        await refused.collect({ entity: "vm:9001" }, later()).catch((e: unknown) => e),
        "unauthorized",
      ),
    ).toBe(true);

    const missing = build(target({ sudo: true }), async () => ({
      stdout: "",
      stderr: "sudo: /usr/local/libexec/infra-plane-hygiene: command not found",
      code: 1,
    }));
    const err = await missing.collect({ entity: "vm:9001" }, later()).catch((e: unknown) => e);
    expect(isHostFactsError(err, "unsupported")).toBe(true);
    expect((err as HostFactsError).message).toContain(COLLECTOR_PATH);
  });

  it("transport failures keep their word and never carry the key", async () => {
    for (const word of ["unreachable", "unauthorized", "host-key-mismatch", "timeout"] as const) {
      const port = build(target(), async () => {
        throw new HostFactsError(word, "refused");
      });
      const err = await port.collect({ entity: "vm:9001" }, later()).catch((e: unknown) => e);
      expect(isHostFactsError(err, word)).toBe(true);
      expect(String((err as Error).message) + String((err as Error).stack)).not.toContain(KEY_BODY);
    }
  });

  it("an unconfigured target is unsupported", async () => {
    const port = build(target(), async () => ({ stdout: "", stderr: "", code: 0 }));
    const err = await port.collect({ entity: "vm:1" }, later()).catch((e: unknown) => e);
    expect(isHostFactsError(err, "unsupported")).toBe(true);
  });

  it("facts and the target list carry no credential, key body or path", async () => {
    const port = build(target(), async () => ({
      stdout: fixture("apt-sudo.txt"),
      stderr: "",
      code: 0,
    }));
    const text = JSON.stringify([
      port.targets(),
      await port.collect({ entity: "vm:9001" }, later()),
    ]);
    for (const needle of [
      KEY_BODY,
      "known_hosts",
      "host-a.example.internal",
      "AAAAC3NzaC1lZDI1NTE5",
      "$6$",
    ]) {
      expect(text).not.toContain(needle);
    }
  });
});

describe("identity resolution", () => {
  it("accepts the key itself or the path of a file that holds it", () => {
    expect(resolveIdentity(KEY)).toBe(KEY);
    expect(resolveIdentity(" /run/secrets/hygiene-key \n", (p) => `read:${p}`)).toBe(
      "read:/run/secrets/hygiene-key",
    );
  });

  it("an unreadable path fails without echoing the value", () => {
    expect(() =>
      resolveIdentity("/run/secrets/hygiene-key", () => {
        throw new Error("EACCES");
      }),
    ).toThrowError("the identity file cannot be read");
  });
});

hostFactsContract("host-ssh over recorded output", async () => ({
  port: createSshHostFacts({
    targets: [target(), target({ entity: "node:pve-a" })],
    exec: async (req) =>
      req.address === "host-a.example.internal"
        ? { stdout: fixture("apt-nosudo.txt"), stderr: "", code: 0 }
        : { stdout: "", stderr: "", code: 0 },
    readFile: () => KNOWN,
  }),
  good: { entity: "vm:9001" },
  failing: { target: { entity: "node:nope" }, word: "unsupported" },
  cleanup: async () => {},
}));
