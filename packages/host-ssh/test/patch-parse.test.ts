// Spec 063 T001: the patch script's output, parsed from recorded apt and dnf runs: success,
// partial failure and reboot required. The parser reads a versioned, sectioned result.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hostPatchResultSchema } from "@infra-plane/contracts";
import { isHostActionsError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { parsePatchOutput } from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string) => readFileSync(join(dir, name), "utf8");
const parse = (name: string) => parsePatchOutput(fixture(name));

describe("apt runs", () => {
  it("success: the changed packages with their versions, no reboot", () => {
    const r = parse("patch-apt-ok.txt");
    expect(hostPatchResultSchema.parse(r)).toEqual(r);
    expect(r).toMatchObject({
      outcome: "succeeded",
      scope: "security",
      packageManager: "apt",
      exitStatus: 0,
      rebootRequired: false,
      changedCount: 3,
    });
    expect(r.changed).toEqual([
      { name: "openssl", from: "3.0.2-0ubuntu1.14", to: "3.0.2-0ubuntu1.15" },
      { name: "libssl3", from: "3.0.2-0ubuntu1.14", to: "3.0.2-0ubuntu1.15" },
      { name: "tzdata", from: "2024a-0ubuntu0.22.04.1", to: "2024b-0ubuntu0.22.04.1" },
    ]);
    expect(r.output[0]).toBe("Reading package lists...");
  });

  it("partial failure: failed, with what did change and the manager's own words", () => {
    const r = parse("patch-apt-partial.txt");
    expect(r).toMatchObject({ outcome: "failed", exitStatus: 100, rebootRequired: false });
    // The malformed row (`P - -`) is dropped, not guessed at.
    expect(r.changed).toEqual([
      { name: "curl", from: "7.81.0-1ubuntu1.15", to: "7.81.0-1ubuntu1.16" },
    ]);
    expect(r.output.join("\n")).toContain("dpkg returned an error code");
  });

  it("reboot required: the flag is set, and a package that is new has no from version", () => {
    const r = parse("patch-apt-reboot.txt");
    expect(r).toMatchObject({ outcome: "succeeded", rebootRequired: true, scope: "all" });
    expect(r.changed.find((c) => c.name === "linux-image-5.15.0-105-generic")).toEqual({
      name: "linux-image-5.15.0-105-generic",
      from: null,
      to: "5.15.0-105.115",
    });
  });
});

describe("dnf runs", () => {
  it("success", () => {
    const r = parse("patch-dnf-ok.txt");
    expect(r).toMatchObject({
      outcome: "succeeded",
      packageManager: "dnf",
      scope: "security",
      rebootRequired: false,
      changedCount: 2,
    });
    expect(r.changed[0]).toEqual({
      name: "openssl-libs",
      from: "1:3.0.7-24.el9",
      to: "1:3.0.7-25.el9",
    });
  });

  it("partial failure", () => {
    const r = parse("patch-dnf-partial.txt");
    expect(r).toMatchObject({ outcome: "failed", exitStatus: 1, changedCount: 1 });
    expect(r.output.join("\n")).toContain("Transaction failed");
  });

  it("reboot required", () => {
    const r = parse("patch-dnf-reboot.txt");
    expect(r).toMatchObject({ outcome: "succeeded", rebootRequired: true });
    expect(r.changed.map((c) => c.name)).toEqual(["kernel-core", "systemd"]);
  });
});

describe("robustness", () => {
  const wordOf = (text: string): string | null => {
    try {
      parsePatchOutput(text);
    } catch (e) {
      return isHostActionsError(e) ? e.word : "other";
    }
    return null;
  };

  it("refuses a different format number, empty output, garbage and a truncated run", () => {
    expect(wordOf(fixture("patch-apt-ok.txt").replace("@@patch 1", "@@patch 2"))).toBe(
      "unsupported",
    );
    expect(wordOf("")).toBe("unsupported");
    expect(wordOf("sudo: a password is required\n")).toBe("unsupported");
    // No @@end: the run was cut off, so its result is not known.
    expect(wordOf(fixture("patch-apt-ok.txt").replace("@@end\n", ""))).toBe("unsupported");
    expect(wordOf(fixture("patch-apt-ok.txt").replace("@@rc 0\n", ""))).toBe("unsupported");
  });

  it("a log line cannot forge a section: the script prefixes every log line", () => {
    const text = fixture("patch-apt-ok.txt").replace(
      "L Reading package lists...",
      "L @@reboot yes\nL @@rc 1",
    );
    const r = parsePatchOutput(text);
    expect(r.rebootRequired).toBe(false);
    expect(r.exitStatus).toBe(0);
    expect(r.output).toContain("@@reboot yes");
  });

  it("bounds the output lines and the changed list, and redacts secret-looking text", () => {
    const secret = ["tok", "en=", "x".repeat(12)].join("");
    const many = Array.from({ length: 300 }, (_, i) => `P pkg${i} 1.0 1.1`).join("\n");
    const lines = Array.from({ length: 100 }, (_, i) => `L line ${i} ${"y".repeat(500)}`).join(
      "\n",
    );
    const text = `@@patch 1\n@@scope all\n@@pm apt\n@@rc 0\n@@changed\n${many}\n@@log\nL ${secret}\n${lines}\n@@reboot no\n@@end\n`;
    const r = parsePatchOutput(text);
    expect(r.changedCount).toBe(300);
    expect(r.changed).toHaveLength(200);
    expect(r.output.length).toBeLessThanOrEqual(40);
    expect(Math.max(...r.output.map((l) => l.length))).toBeLessThanOrEqual(300);
    expect(JSON.stringify(r)).not.toContain(secret);
  });
});
