import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hostFactsSchema } from "@infra-plane/contracts";
import { isHostFactsError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { parseAuthorizedKeyLine, parseCollectorOutput } from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string) => readFileSync(join(dir, name), "utf8");
const NOW = new Date("2026-12-12T10:00:00.000Z");
const parse = (name: string, entity = "vm:9001") =>
  parseCollectorOutput(fixture(name), { entity, now: NOW });

const ADMIN = "SHA256:RZPTdX1bx+xZ96iymsjY7LZR62Gn6SXy2kJX7bxgG8Q";
const DEPLOY = "SHA256:JaqosDiYNG7DEylkBbqCvua2MqLD7GUs8lirszXyXfM";
const BACKUP = "SHA256:lQQbEpmScwSKMqnwE6w5NQYe0XRvXs2WXf5kaK4v5KA";

const parts = (f: { unreadable: { part: string }[] }) => f.unreadable.map((u) => u.part).sort();

describe("apt host with the sudo rule", () => {
  const f = parse("apt-sudo.txt");

  it("reads os, updates with security first, reboot reason", () => {
    expect(hostFactsSchema.parse(f)).toEqual(f);
    expect(f.collectedAt).toBe(NOW.toISOString());
    expect(f.os).toEqual({ family: "ubuntu", version: "22.04", name: "Ubuntu 22.04.4 LTS" });
    expect(f.packageManager).toBe("apt");
    expect(f.updates).toMatchObject({ pending: 5, security: 3, truncated: false });
    expect(f.updates?.items.map((u) => [u.name, u.security])).toEqual([
      ["libssl3", true],
      ["openssl", true],
      ["tzdata", true],
      ["curl", false],
      ["vim", false],
    ]);
    expect(f.updates?.items[1]?.version).toBe("3.0.2-0ubuntu1.15");
    expect(f.reboot).toEqual({ required: true, reason: "new kernel" });
  });

  it("lists login accounts with password flags and groups keys by fingerprint", () => {
    expect(f.accounts).toEqual([
      { name: "root", uid: 0, shell: "/bin/bash", passwordSet: false },
      { name: "opsuser", uid: 1000, shell: "/bin/bash", passwordSet: true },
      { name: "svc-hygiene", uid: 1001, shell: "/bin/sh", passwordSet: false },
    ]);
    expect(f.keys).toEqual(
      [
        {
          fingerprint: DEPLOY,
          type: "ssh-ed25519",
          comment: "deploy@example.internal",
          accounts: ["opsuser"],
        },
        {
          fingerprint: BACKUP,
          type: "ssh-ed25519",
          comment: "backup@example.internal",
          accounts: ["svc-hygiene"],
        },
        {
          fingerprint: ADMIN,
          type: "ssh-ed25519",
          comment: "admin@example.internal",
          accounts: ["opsuser", "root"],
        },
      ].sort((a, b) => a.fingerprint.localeCompare(b.fingerprint)),
    );
    expect(f.unreadable).toEqual([]);
  });
});

describe("apt host without the sudo rule", () => {
  const f = parse("apt-nosudo.txt", "node:pve-a");

  it("keeps what is readable and names what is not", () => {
    expect(hostFactsSchema.parse(f)).toEqual(f);
    expect(f.os?.family).toBe("debian");
    expect(f.updates).toMatchObject({ pending: 0, security: 0, items: [] });
    expect(f.reboot).toEqual({ required: false, reason: null });
    expect(f.accounts?.map((a) => a.passwordSet)).toEqual([null, null, null]);
    expect(f.keys).toEqual([
      {
        fingerprint: BACKUP,
        type: "ssh-ed25519",
        comment: "backup@example.internal",
        accounts: ["svc-hygiene"],
      },
    ]);
    expect(parts(f)).toEqual(["keys", "passwords"]);
    expect(f.unreadable.find((u) => u.part === "keys")?.reason).toContain("root, opsuser");
  });
});

describe("dnf host with the sudo rule", () => {
  const f = parse("dnf-sudo.txt");

  it("reads updates, security split, obsoleting rows ignored, reboot reason", () => {
    expect(f.os).toEqual({
      family: "rhel",
      version: "9.3",
      name: "Red Hat Enterprise Linux 9.3 (Plow)",
    });
    expect(f.packageManager).toBe("dnf");
    expect(f.updates).toMatchObject({ pending: 4, security: 2 });
    expect(f.updates?.items.map((u) => u.name)).toEqual([
      "kernel",
      "openssl-libs",
      "bash",
      "tzdata",
    ]);
    expect(f.updates?.items[1]?.version).toBe("1:3.0.7-27.el9");
    expect(f.reboot).toEqual({ required: true, reason: "new kernel" });
    expect(f.accounts?.map((a) => a.passwordSet)).toEqual([true, true]);
    expect(f.keys?.find((k) => k.fingerprint === ADMIN)?.accounts).toEqual(["opsuser", "root"]);
    expect(f.unreadable).toEqual([]);
  });
});

describe("dnf host without the sudo rule", () => {
  const f = parse("dnf-nosudo.txt");

  it("reports an unreadable package cache, no reboot, and unreadable keys and passwords", () => {
    expect(f.updates).toBeNull();
    expect(f.reboot).toEqual({ required: false, reason: null });
    expect(f.keys).toBeNull();
    expect(f.accounts?.map((a) => a.passwordSet)).toEqual([null, null]);
    expect(parts(f)).toEqual(["keys", "passwords", "updates"]);
  });
});

describe("failure shapes", () => {
  it("refuses output that is not the collector's, as unsupported", () => {
    expect(() => parse("garbage.txt")).toThrowError(/collector output/);
    try {
      parse("garbage.txt");
    } catch (err) {
      expect(isHostFactsError(err, "unsupported")).toBe(true);
    }
    expect(() => parseCollectorOutput("", { entity: "vm:1", now: NOW })).toThrow();
  });

  it("refuses another collector format as unsupported", () => {
    const err = (() => {
      try {
        parseCollectorOutput("@@collector 2\n@@end\n", { entity: "vm:1", now: NOW });
      } catch (e) {
        return e;
      }
    })();
    expect(isHostFactsError(err, "unsupported")).toBe(true);
  });

  it("turns cut-short output into facts with the missing parts named", () => {
    const f = parse("partial.txt");
    expect(hostFactsSchema.parse(f)).toEqual(f);
    expect(f.os?.family).toBe("debian");
    expect(f.updates).toBeNull();
    expect(f.reboot).toBeNull();
    expect(f.accounts).toBeNull();
    expect(f.keys).toBeNull();
    expect(parts(f)).toEqual(["accounts", "keys", "passwords", "reboot", "updates"]);
    expect(f.unreadable.every((u) => u.reason.length > 0)).toBe(true);
  });

  it("reports an unsupported package manager as not readable", () => {
    const f = parse("forged.txt");
    expect(f.packageManager).toBe("unknown");
    expect(f.updates).toBeNull();
    expect(f.reboot).toBeNull();
    expect(parts(f)).toEqual(["reboot", "updates"]);
  });

  it("caps the listed updates at 200 and keeps the counts complete", () => {
    const lines = Array.from(
      { length: 250 },
      (_, i) =>
        `pkg${String(i).padStart(3, "0")}/jammy-${i < 10 ? "security" : "updates"} 1.${i} amd64 [upgradable from: 1.0]`,
    );
    const text = `@@collector 1\n@@pm apt\n@@updates\nListing...\n${lines.join("\n")}\n@@updates-rc 0\n@@end\n`;
    const f = parseCollectorOutput(text, { entity: "vm:1", now: NOW });
    expect(f.updates).toMatchObject({ pending: 250, security: 10, truncated: true });
    expect(f.updates?.items).toHaveLength(200);
    expect(f.updates?.items.slice(0, 10).every((u) => u.security)).toBe(true);
  });
});

describe("secrets never reach the facts", () => {
  it("ignores a hash line and a forged section header inside a key file", () => {
    const f = parse("forged.txt");
    const text = JSON.stringify(f);
    expect(text).not.toContain("$6$");
    expect(text).not.toContain("Zm9yZ2VkaGFzaGJvZHl0aGF0");
    expect(f.accounts?.find((a) => a.name === "opsuser")?.passwordSet).toBeNull();
    expect(f.accounts?.find((a) => a.name === "root")?.passwordSet).toBe(true);
    // The forged "@@keys root" line sat in opsuser's file behind the K prefix: it is no header.
    expect(f.keys).toEqual([
      {
        fingerprint: DEPLOY,
        type: "ssh-ed25519",
        comment: "deploy@example.internal",
        accounts: ["root"],
      },
    ]);
  });

  it("never carries a key body, in any fixture's facts or error", () => {
    for (const name of ["apt-sudo.txt", "apt-nosudo.txt", "dnf-sudo.txt", "dnf-nosudo.txt"]) {
      const text = JSON.stringify(parse(name));
      expect(text).not.toMatch(/AAAAC3NzaC1lZDI1NTE5/);
      expect(text).not.toMatch(/ssh-ed25519 AAAA/);
    }
  });

  it("parses option-prefixed, rsa and malformed key lines", () => {
    const k = parseAuthorizedKeyLine(
      'from="192.0.2.10, 192.0.2.11",no-pty ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHleEZ1DFKugPd+/MKL67gyGVsBX7KYb5zbB8oRIDXqs deploy at example',
    );
    expect(k).toEqual({ fingerprint: DEPLOY, type: "ssh-ed25519", comment: "deploy at example" });
    expect(parseAuthorizedKeyLine("# ssh-ed25519 AAAA")).toBeNull();
    expect(parseAuthorizedKeyLine("ssh-ed25519 not-base64!")).toBeNull();
    // A body whose embedded type differs from the declared one is refused.
    expect(
      parseAuthorizedKeyLine(
        "ssh-rsa AAAAC3NzaC1lZDI1NTE5AAAAIHleEZ1DFKugPd+/MKL67gyGVsBX7KYb5zbB8oRIDXqs x",
      ),
    ).toBeNull();
  });
});
