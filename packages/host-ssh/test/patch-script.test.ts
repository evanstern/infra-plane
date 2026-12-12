// Spec 063 T001: the fixed patch script. It is the only thing the patch adapter ever runs, so its
// text is pinned: the docs carry the same text, it takes one argument, it touches the package
// manager and its own temp directory and nothing else, and it never reboots.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PATCH_PATH, PATCH_SCRIPT, PATCH_VERSION } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const code = PATCH_SCRIPT.split("\n")
  .filter((l) => !l.trim().startsWith("#"))
  .join("\n");

describe("the embedded patch script", () => {
  it("is installed at the fixed path and carries its format number", () => {
    expect(PATCH_PATH).toBe("/usr/local/libexec/infra-plane-patch");
    expect(PATCH_VERSION).toBe(1);
    expect(PATCH_SCRIPT.startsWith("#!/bin/sh\n")).toBe(true);
    expect(code).toContain(`echo "@@patch ${PATCH_VERSION}"`);
  });

  it("matches the block printed in docs/host-hygiene.md", () => {
    const doc = readFileSync(join(here, "../../../docs/host-hygiene.md"), "utf8");
    const m = /<!-- patch-script:begin -->\s*```sh\n([\s\S]*?)```\s*<!-- patch-script:end -->/.exec(
      doc,
    );
    expect(m).not.toBeNull();
    expect(m?.[1]).toBe(PATCH_SCRIPT);
  });

  it("runs only the package manager commands and its own bookkeeping", () => {
    const words = code
      .split(/[\s;|&()]+/)
      .map((w) => w.replace(/^["']|["']$/g, ""))
      .filter(Boolean);
    const forbidden = [
      "sudo",
      "su",
      "reboot",
      "shutdown",
      "halt",
      "poweroff",
      "systemctl",
      "service",
      "curl",
      "wget",
      "nc",
      "ssh",
      "scp",
      "useradd",
      "usermod",
      "userdel",
      "passwd",
      "chmod",
      "chown",
      "mv",
      "cp",
      "dd",
      "kill",
      "eval",
    ];
    for (const w of forbidden) expect(words, `uses ${w}`).not.toContain(w);
    // Writes go only to its own temp directory or to /dev/null.
    for (const m of code.replace(/2>&1/g, "").matchAll(/>>?\s*("?)([^\s"]+)\1/g)) {
      expect(m[2]).toMatch(/^(\$tmp\/[a-z]+|\/dev\/null)$/);
    }
    expect(code).not.toMatch(/\bremove\b|\bautoremove\b|\bpurge\b|dist-upgrade|full-upgrade/);
  });

  it("upgrades non-interactively: apt-get with --with-new-pkgs, and dnf with -y and --security", () => {
    expect(code).toMatch(/apt-get -y -q update/);
    expect(code).toMatch(/upgrade/);
    expect(code).toContain("--with-new-pkgs");
    expect(code).toContain("--only-upgrade");
    expect(code).toContain("DEBIAN_FRONTEND=noninteractive");
    expect(code).toMatch(/dnf -y upgrade --security/);
    expect(code).toMatch(/dnf -y upgrade\b/);
  });

  it("takes one argument and refuses anything but all or security without touching a package", () => {
    const run = spawnSync("sh", ["-c", PATCH_SCRIPT, "patch", "everything; rm -rf /"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(run.stdout.split("\n").slice(0, 3)).toEqual(["@@patch 1", "@@scope invalid", "@@rc 64"]);
    expect(run.stdout).toContain("@@end");
    const none = spawnSync("sh", ["-c", PATCH_SCRIPT, "patch"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(none.stdout).toContain("@@rc 64");
  });
});
