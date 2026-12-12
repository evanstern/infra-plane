// Spec 119 SC1: the parser reads `infra-plane-sh` blocks with host, title and timeout; a value
// substituted into the command is shell-quoted, so a parameter holding `'; rm -rf /` arrives as one
// literal word; the host must be an entity key (or one placeholder that resolves to one).
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  parseRunbook,
  resolveCommand,
  shellQuote,
  withDerived,
} from "../src/app/runbooks/parse.js";

const none = (): string | null => null;
const fence = "```";
const doc = (...blocks: string[]): string => blocks.join("\n\n");
const sh = (info: string, body: string): string =>
  `${fence}infra-plane-sh ${info}\n${body}\n${fence}`;

describe("infra-plane-sh blocks (SC1)", () => {
  it("reads host, title and timeout, and the body as the command", () => {
    const p = parseRunbook(
      doc(
        "# Check",
        sh('host=vm:9004 title="Check uptime" timeout=30', "uptime\ndf -h /"),
        sh("host=node:node-b", "id"),
        sh("host={{entity}}", "hostname"),
      ),
      none,
    );
    expect(p.cells).toHaveLength(3);
    expect(p.cells[0]).toMatchObject({
      kind: "command",
      host: "vm:9004",
      title: "Check uptime",
      timeoutSec: 30,
      tool: null,
      reason: null,
      input: { host: "vm:9004", command: "uptime\ndf -h /", timeoutSec: 30 },
    });
    expect(p.cells[1]).toMatchObject({ host: "node:node-b", timeoutSec: 60, reason: null });
    expect(p.cells[2]).toMatchObject({ host: "{{entity}}", reason: null });
  });

  it("numbers command and tool cells together, in document order", () => {
    const p = parseRunbook(
      doc("```infra-plane tool=get_vm\nvmid: 1\n```", sh("host=vm:1", "id")),
      (t) => (t === "get_vm" ? null : "unknown"),
    );
    expect(p.cells.map((c) => [c.index, c.kind])).toEqual([
      [0, "tool"],
      [1, "command"],
    ]);
  });

  it("reports an invalid block with its reason and keeps the rest running", () => {
    const p = parseRunbook(
      doc(
        sh("title=x", "id"),
        sh("host=web-1", "id"),
        sh("host=vm:1 timeout=0", "id"),
        sh("host=vm:1 timeout=601", "id"),
        sh("host=vm:1 timeout=abc", "id"),
        sh("host=vm:1", ""),
        sh("host=vm:1", "x".repeat(4001)),
        sh("host=vm:1", "echo {{nope}}"),
        sh("host=vm:1", "id"),
        `${fence}infra-plane-sh host=vm:1\nnever closed`,
      ),
      none,
    );
    const reasons = p.cells.map((c) => c.reason);
    expect(reasons[0]).toMatch(/names no host/);
    expect(reasons[1]).toMatch(/host must be vm:<vmid>, node:<name>/);
    expect(reasons[2]).toMatch(/timeout must be a whole number/);
    expect(reasons[3]).toMatch(/timeout must be a whole number/);
    expect(reasons[4]).toMatch(/timeout must be a whole number/);
    expect(reasons[5]).toMatch(/command is empty/);
    expect(reasons[6]).toMatch(/longer than 4000/);
    expect(reasons[7]).toMatch(/does not declare/);
    expect(reasons[8]).toBeNull();
    expect(reasons[9]).toMatch(/never closed/);
  });

  it("checks a placeholder in host= against the declared parameters", () => {
    const p = parseRunbook(
      doc(
        "```infra-plane-params\nbox: { description: the host }\n```",
        sh("host={{box}}", "id"),
        sh("host={{other}}", "id"),
      ),
      none,
    );
    expect(p.cells[0]?.reason).toBeNull();
    expect(p.cells[1]?.reason).toMatch(/does not declare/);
  });

  it("host= must be an entity key or exactly one placeholder, not text around one", () => {
    const p = parseRunbook(doc(sh("host=vm:{{vmid}}", "id")), none);
    expect(p.cells[0]?.reason).toMatch(/host must be vm:<vmid>, node:<name> or one/);
  });
});

describe("shell quoting of substituted values (SC1)", () => {
  it("single-quotes a value and escapes an embedded quote as '\\''", () => {
    expect(shellQuote("plain")).toBe("'plain'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(shellQuote("")).toBe("''");
    expect(shellQuote("a b; c")).toBe("'a b; c'");
  });

  it("a parameter holding '; rm -rf / arrives as one literal argument, run for real by /bin/sh", () => {
    const hostile = "'; rm -rf /";
    const r = resolveCommand(
      { host: "vm:9004", command: "printf '%s\\n' {{note}}", timeoutSec: 60 },
      { note: hostile },
    );
    expect(r.command).toBe("printf '%s\\n' ''\\''; rm -rf /'");
    // Prove it with a real shell: exactly one argument comes out, equal to the hostile text.
    const out = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8" });
    expect(out.stdout).toBe(`${hostile}\n`);
    expect(out.stderr).toBe("");
    const argc = spawnSync("/bin/sh", ["-c", `set -- ${shellQuote(hostile)}; echo $#`], {
      encoding: "utf8",
    });
    expect(argc.stdout.trim()).toBe("1");
  });

  it("every placeholder is quoted, whatever it holds: spaces, $(), backticks, newlines", () => {
    for (const v of ["a b", "$(id)", "`id`", "x\ny", "$HOME", 'a"b', "*", "a;b|c&d"]) {
      const r = resolveCommand({ host: "vm:1", command: "printf %s {{v}}" }, { v });
      const out = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8" });
      expect(out.stdout).toBe(v);
    }
  });

  it("the same value used twice is quoted both times; the host is substituted as plain text", () => {
    const r = resolveCommand(
      { host: "{{entity}}", command: "echo {{n}} {{n}}", timeoutSec: 5 },
      withDerived({ entity: "vm:9004", n: "a b" }),
    );
    expect(r).toEqual({ host: "vm:9004", command: "echo 'a b' 'a b'", timeoutSec: 5 });
  });

  it("a host that does not resolve to an entity key, or a missing or NUL value, is refused", () => {
    expect(() => resolveCommand({ host: "{{h}}", command: "id" }, { h: "web-1" })).toThrow(
      /vm:<vmid> or node:<name>/,
    );
    expect(() => resolveCommand({ host: "{{h}}", command: "id" }, { h: "vm:1; id" })).toThrow();
    expect(() => resolveCommand({ host: "vm:1", command: "echo {{x}}" }, {})).toThrow(
      /no value for \{\{x\}\}/,
    );
    expect(() => resolveCommand({ host: "vm:1", command: "echo {{x}}" }, { x: "a\0b" })).toThrow(
      /NUL/,
    );
  });

  it("refuses a command that grows past 4,000 characters once filled", () => {
    expect(() =>
      resolveCommand({ host: "vm:1", command: "echo {{x}}" }, { x: "'".repeat(2000) }),
    ).toThrow(/longer than 4000/);
  });
});
