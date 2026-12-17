// Spec 187 D6: the guest agent run with a pipe in place of vsock, and the host-side protocol
// encode/decode with odd bytes. Needs only sh, base64, tr, head, mktemp and timeout.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { PortError, SANDBOX_FILE_MAX, SANDBOX_STREAM_MAX } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decodeExec,
  decodeFile,
  decodePut,
  encodeExec,
  encodeGet,
  encodePing,
  encodePut,
  isReady,
  replyLines,
} from "../src/protocol.js";

const guest = (name: string): string => fileURLToPath(new URL(`../guest/${name}`, import.meta.url));
let root = "";

beforeAll(() => {
  root = mkdtempSync(`${tmpdir()}/ipagent-`);
  mkdirSync(`${root}/work`);
  mkdirSync(`${root}/tmp`);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** One request through the agent; the reply lines as the host sees them after the OK line. */
const talk = (request: string): string[] => {
  const r = spawnSync("sh", [guest("ip-agent.sh"), "handle"], {
    input: request,
    encoding: "utf8",
    env: { ...process.env, IP_AGENT_ROOT: root, IP_AGENT_TMP: `${root}/tmp` },
    maxBuffer: 16 * 1024 * 1024,
  });
  return (replyLines(`OK 1\n${r.stdout}`) ?? []) as string[];
};

const exec = (argv: string[], o: Partial<Parameters<typeof encodeExec>[0]> = {}) =>
  decodeExec(talk(encodeExec({ timeoutSec: 10, argv, env: {}, cwd: "/work", ...o })));

describe("guest scripts", () => {
  it("are valid sh", () => {
    for (const f of ["ip-agent.sh", "build-rootfs.sh"]) {
      expect(spawnSync("sh", ["-n", guest(f)]).status).toBe(0);
    }
  });
});

describe("guest agent over a pipe", () => {
  it("answers PING", () => {
    expect(isReady(talk(encodePing()))).toBe(true);
  });

  it("runs a command with odd bytes in its arguments, env and stdin", () => {
    const odd = "a\n'b\"c $HOME `x` \\ é\n";
    expect(exec(["sh", "-c", 'printf %s "$1"', "sh", odd]).stdout).toBe(odd);
    expect(exec(["sh", "-c", 'printf %s "$FOO"'], { env: { FOO: odd } }).stdout).toBe(odd);
    expect(exec(["cat"], { stdin: odd }).stdout).toBe(odd);
    const bad = exec(["sh", "-c", "printf '\\377ok'"]);
    expect(bad.stdout).toBe("\uFFFDok");
  });

  it("reports exit codes, stderr and a missing program", () => {
    const r = exec(["sh", "-c", "echo out; echo err >&2; exit 3"]);
    expect(r).toMatchObject({ exitCode: 3, stdout: "out\n", stderr: "err\n", timedOut: false });
    expect(exec(["no-such-program-here"]).exitCode).toBe(127);
  });

  it("stops a command at its timeout", () => {
    const r = exec(["sleep", "30"], { timeoutSec: 1 });
    expect(r.timedOut).toBe(true);
  });

  it("runs in the given directory and refuses one outside /work", () => {
    expect(exec(["pwd"]).stdout.trim()).toBe(`${root}/work`);
    expect(() => exec(["pwd"], { cwd: "/etc" })).toThrow(PortError);
  });

  it("cuts a stream just past the cap, for the host to mark", () => {
    const r = exec(["sh", "-c", "head -c 100000 /dev/zero | tr '\\0' a"]);
    expect(r.stdout.length).toBe(SANDBOX_STREAM_MAX);
    expect(r.truncated).toBe(true);
  });

  it("rejects a bad environment name", () => {
    expect(exec(["true"], { env: { "1BAD": "x" } }).exitCode).toBe(125);
  });

  it("puts and gets a file of arbitrary bytes, with its mode", () => {
    const bytes = Uint8Array.from([0, 10, 13, 34, 39, 92, 255, 254, 10, 10]);
    decodePut(talk(encodePut("/work/d/odd.bin", 0o600, bytes)));
    expect([...decodeFile(talk(encodeGet("/work/d/odd.bin")))]).toEqual([...bytes]);
    expect(readFileSync(`${root}/work/d/odd.bin`).length).toBe(bytes.length);
    expect(exec(["ls", "-l", "d/odd.bin"]).stdout.startsWith("-rw-------")).toBe(true);
  });

  it("puts an empty file", () => {
    decodePut(talk(encodePut("/work/empty", 0o644, new Uint8Array())));
    expect(decodeFile(talk(encodeGet("/work/empty"))).length).toBe(0);
  });

  it("confines paths to /work", () => {
    const evil = new Uint8Array([1]);
    for (const p of ["/etc/passwd", "/work/../etc/x", "/workx/a", "/work//a", "/work/./a"]) {
      expect(() => decodePut(talk(encodePut(p, 0o644, evil)))).toThrow(PortError);
      expect(() => decodeFile(talk(encodeGet(p)))).toThrow(PortError);
    }
  });

  it("answers a missing file as not found, a bad mode and an unknown command as errors", () => {
    expect(() => decodeFile(talk(encodeGet("/work/none")))).toThrow(/not found/);
    expect(() => decodePut(talk("PUT L3dvcmsveA== 9z AA==\n"))).toThrow(PortError);
    expect(talk("NOPE\n")[0]).toMatch(/^ERR /);
  });

  it("cuts a file read one byte past the cap", () => {
    spawnSync("sh", ["-c", `head -c ${SANDBOX_FILE_MAX + 50} /dev/zero > "${root}/work/big"`]);
    expect(() => decodeFile(talk(encodeGet("/work/big")))).toThrow(/too large/);
  });
});

describe("host protocol", () => {
  it("encodes an exec request exactly", () => {
    expect(
      encodeExec({
        timeoutSec: 5,
        cwd: "/work",
        argv: ["echo", "a b"],
        env: { K: "v" },
        stdin: "in",
      }),
    ).toBe(
      ["EXEC 5 L3dvcms= 2", "ZWNobw==", "YSBi", "ENV 1", "K=dg==", "STDIN aW4=", ""].join("\n"),
    );
    expect(encodeExec({ timeoutSec: 1, argv: ["x"], env: {} })).toContain("EXEC 1 - 1\n");
  });

  it("refuses a reply it cannot read", () => {
    expect(replyLines("garbage\n")).toBeNull();
    expect(() => decodeExec(["EXIT x y"])).toThrow(PortError);
    expect(() => decodeExec(["EXIT 0 0", "STDOUT !!!", "STDERR "])).toThrow(PortError);
  });
});
