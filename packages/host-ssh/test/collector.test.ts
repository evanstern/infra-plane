import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COLLECTOR_PATH, COLLECTOR_SCRIPT } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));

/** The script without comment lines. */
const code = COLLECTOR_SCRIPT.split("\n")
  .filter((l) => !l.trim().startsWith("#"))
  .join("\n");

const words = (text: string): string[] =>
  text
    .split(/[\s;|&()]+/)
    .map((w) => w.replace(/^["']|["']$/g, ""))
    .filter(Boolean);

describe("the embedded collector script is read-only", () => {
  it("has no redirects, heredocs or here-strings", () => {
    expect(code).not.toMatch(/[<>]/);
  });

  it("runs no write, install, upgrade, remove, user-management or network command", () => {
    const forbidden = new Set([
      "rm",
      "rmdir",
      "mv",
      "cp",
      "tee",
      "dd",
      "touch",
      "mkdir",
      "ln",
      "truncate",
      "install",
      "chmod",
      "chown",
      "chgrp",
      "useradd",
      "usermod",
      "userdel",
      "groupadd",
      "groupmod",
      "groupdel",
      "passwd",
      "chpasswd",
      "adduser",
      "deluser",
      "visudo",
      "sudo",
      "su",
      "kill",
      "pkill",
      "reboot",
      "shutdown",
      "halt",
      "poweroff",
      "systemctl",
      "service",
      "mount",
      "umount",
      "curl",
      "wget",
      "nc",
      "ncat",
      "ssh",
      "scp",
      "sftp",
      "ftp",
      "telnet",
      "yum",
      "dpkg",
      "rpm",
      "apt-get",
      "snap",
      "pip",
      "npm",
      "eval",
      "exec",
      "source",
      "python",
      "python3",
      "perl",
      "ruby",
      // package-manager verbs that write
      "update",
      "upgrade",
      "dist-upgrade",
      "full-upgrade",
      "remove",
      "purge",
      "autoremove",
      "erase",
      "downgrade",
      "distro-sync",
      "reinstall",
      "makecache",
      "clean",
    ]);
    for (const w of words(code)) {
      if (w.includes("/")) continue; // paths are checked by the command allow-list below
      expect(forbidden.has(w), `forbidden word in collector: ${w}`).toBe(false);
    }
    expect(code).not.toMatch(/sed\s+(-[a-zA-Z]*i|--in-place)/);
    expect(code).not.toMatch(/^\s*apt\s+(?!list\b)/m);
    expect(code).not.toMatch(/^\s*dnf\b(?![^\n]*(check-update|needs-restarting))/m);
  });

  it("uses only the commands it is meant to", () => {
    const allowed = new Set([
      "echo",
      "grep",
      "apt",
      "cat",
      "dnf",
      "awk",
      "cut",
      "while",
      "do",
      "done",
      "read",
      "case",
      "esac",
      "continue",
      "if",
      "then",
      "else",
      "elif",
      "fi",
      "sed",
      "id",
      "main",
      "[",
      "]",
    ]);
    const commandWords = code
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => words(l)[0])
      .filter((w): w is string => w !== undefined);
    for (const w of commandWords) {
      if (/^[A-Za-z_]+=/.test(w) || /^\*\//.test(w) || w === "}" || w === "main()" || w === "{")
        continue;
      expect(allowed.has(w), `unexpected command: ${w}`).toBe(true);
    }
  });

  it("is one function called on the last line, so a piped script cannot be consumed", () => {
    const lines = COLLECTOR_SCRIPT.trimEnd().split("\n");
    expect(lines[0]).toBe("#!/bin/sh");
    expect(lines.at(-1)).toBe("main");
    expect(lines.filter((l) => l === "main")).toHaveLength(1);
  });

  it("reduces the shadow file on the host and prefixes key lines", () => {
    expect(code).toContain('print $1 ":set"');
    expect(code).not.toMatch(/cat \/etc\/shadow/);
    expect(code).toContain("sed 's/^/K /'");
  });
});

describe("the script in docs/host-hygiene.md", () => {
  it("equals the embedded constant and names the install path", () => {
    const doc = readFileSync(join(here, "../../../docs/host-hygiene.md"), "utf8");
    const m = /<!-- collector:begin -->\s*```sh\n([\s\S]*?)```\s*<!-- collector:end -->/.exec(doc);
    expect(m, "collector markers and a sh fence").not.toBeNull();
    expect(m?.[1]).toBe(COLLECTOR_SCRIPT);
    expect(doc).toContain(COLLECTOR_PATH);
  });
});
