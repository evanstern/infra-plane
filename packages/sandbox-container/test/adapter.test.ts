import { isPortError, SANDBOX_FILE_MAX, SANDBOX_STREAM_MAX } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { type ContainerSandboxOptions, createContainerSandbox, dialectOf } from "../src/index.js";
import { packTar, unpackTar } from "../src/tar.js";
import { createFakeCli } from "./fixtures/fake-cli.js";

const spec = {
  image: "registry.example.internal/check-tools@sha256:demo",
  cpu: 2,
  memoryMb: 768,
  diskMb: 3072,
  network: "none" as const,
  idleSec: 600,
  labels: {},
};

const build = (
  dialect: "podman" | "docker",
  extra: Partial<ContainerSandboxOptions> = {},
  seed?: (c: ReturnType<typeof createFakeCli>) => void,
) => {
  const cli = createFakeCli(dialect);
  seed?.(cli);
  const port = createContainerSandbox({
    cli: dialect,
    images: cli.images,
    host: cli,
    newId: () => "ip-0123456789ab",
    clock: () => new Date("2026-01-01T00:00:00Z"),
    ...extra,
  });
  return { cli, port };
};

const rejected = async (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

describe("open flags (D3)", () => {
  it.each(["podman", "docker"] as const)("runs exactly these arguments with %s", async (d) => {
    const { cli, port } = build(d);
    const sb = await port.open(spec);
    expect(sb).toMatchObject({ id: "ip-0123456789ab", kind: "container" });
    expect(cli.calls[0]).toEqual([
      d,
      "run",
      "-d",
      "--name",
      "ip-0123456789ab",
      "--pull",
      "never",
      "--runtime",
      "runsc",
      "--network",
      "none",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--pids-limit",
      "256",
      "--user",
      "65534:65534",
      "--cpus",
      "2",
      "--memory",
      "768m",
      "--tmpfs",
      "/work:rw,size=3072m,mode=1777",
      "--label",
      "infra-plane.sandbox=1",
      "--label",
      "infra-plane.sandbox.id=ip-0123456789ab",
      spec.image,
      "sleep",
      "infinity",
    ]);
  });

  it("uses the configured keep-alive, pull policy and runtime", async () => {
    const { cli, port } = build("docker", {
      keepalive: ["tail", "-f", "/dev/null"],
      pull: "missing",
      runtime: "runc",
      allowUnsandboxed: true,
    });
    await port.open(spec);
    const argv = cli.calls[0] ?? [];
    expect(argv.slice(-4)).toEqual([spec.image, "tail", "-f", "/dev/null"]);
    expect(argv).toContain("missing");
    expect(argv[argv.indexOf("--runtime") + 1]).toBe("runc");
  });

  it("refuses an image that is not allowed, and any network", async () => {
    const { cli, port } = build("docker");
    expect(isPortError(await rejected(port.open({ ...spec, image: "other:1" })), "Invalid")).toBe(
      true,
    );
    expect(
      isPortError(
        await rejected(port.open({ ...spec, network: { allow: ["a.example.internal"] } })),
        "Invalid",
      ),
    ).toBe(true);
    expect(cli.calls).toHaveLength(0);
    expect(port.capabilities()).toMatchObject({ network: "none", images: [spec.image] });
  });

  it("removes a container that failed to start", async () => {
    const { cli, port } = build("podman", {}, (c) => {
      c.runtimes = ["runc"];
    });
    expect(isPortError(await rejected(port.open(spec)), "Unreachable")).toBe(true);
    expect(cli.calls.at(-1)).toEqual(["podman", "rm", "-f", "ip-0123456789ab"]);
  });
});

describe("runtime refusal (D2, D6)", () => {
  it("refuses runc unless unsandboxed is allowed", () => {
    expect(() => build("docker", { runtime: "runc" })).toThrow(/not gVisor/);
    expect(() => build("docker", { runtime: "runc", allowUnsandboxed: true })).not.toThrow();
  });

  it("refuses a missing runsc at start-up, naming the doc page", async () => {
    const { port } = build("docker", {}, (c) => {
      c.runtimes = ["runc"];
    });
    const err = await rejected(port.startupCheck());
    expect(isPortError(err, "Invalid")).toBe(true);
    expect((err as Error).message).toContain("docs/sandbox/container.md");
  });

  it("refuses a podman runtime it cannot confirm when verify is off", async () => {
    const { port } = build("podman", { verify: false });
    expect(isPortError(await rejected(port.startupCheck()), "Invalid")).toBe(true);
  });

  it("refuses a podman runtime the probe cannot start", async () => {
    const { port } = build("podman", {}, (c) => {
      c.runtimes = ["runc"];
    });
    const err = await rejected(port.startupCheck());
    expect((err as Error).message).toContain("docs/sandbox/container.md");
  });
});

describe("verify probe (D6)", () => {
  it.each(["podman", "docker"] as const)("passes when dmesg shows gVisor (%s)", async (d) => {
    const { cli, port } = build(d);
    await port.startupCheck();
    expect(port.lastVerify()).toEqual({ at: "2026-01-01T00:00:00.000Z", gvisor: true });
    expect(port.detail()).toBe(`${d}, runsc, verified gVisor at 2026-01-01T00:00:00.000Z`);
    expect(cli.containers.size).toBe(0);
    expect(cli.calls.some((c) => c.includes("dmesg"))).toBe(true);
  });

  it("refuses when the probe shows no gVisor", async () => {
    const { cli, port } = build("docker", {}, (c) => {
      c.programs.dmesg = () => ({ stdout: "Linux version 6.1.0\n" });
    });
    const err = await rejected(port.startupCheck());
    expect(isPortError(err, "Invalid")).toBe(true);
    expect(port.lastVerify()?.gvisor).toBe(false);
    expect(cli.containers.size).toBe(0);
  });

  it("with runc allowed, passes and says no gVisor", async () => {
    const { port } = build("docker", { runtime: "runc", allowUnsandboxed: true });
    await port.startupCheck();
    expect(port.lastVerify()?.gvisor).toBe(false);
    expect(port.detail()).toContain("no gVisor (unsandboxed allowed)");
  });

  it("verify off opens no probe", async () => {
    const { cli, port } = build("docker", { verify: false });
    await port.startupCheck();
    expect(cli.calls.every((c) => c[1] === "info")).toBe(true);
    expect(port.detail()).toBe("docker, runsc, verify off");
  });
});

describe("exec (D4)", () => {
  it("passes cwd, env and stdin as a list", async () => {
    const { cli, port } = build("docker");
    const sb = await port.open(spec);
    await port.exec(sb, ["echo", "a b", "$(x)"], {
      cwd: "/work/sub",
      env: { A: "1", B: "x=y" },
      timeoutSec: 5,
      stdin: "in",
    });
    expect(cli.calls.at(-1)).toEqual([
      "docker",
      "exec",
      "-i",
      "-w",
      "/work/sub",
      "-e",
      "A=1",
      "-e",
      "B=x=y",
      "ip-0123456789ab",
      "echo",
      "a b",
      "$(x)",
    ]);
  });

  it("refuses a bad env name, an empty argv and a cwd outside /work", async () => {
    const { port } = build("docker");
    const sb = await port.open(spec);
    for (const o of [
      { env: { "A B": "1" }, timeoutSec: 5 },
      { cwd: "/work/../etc", timeoutSec: 5 },
    ]) {
      expect(isPortError(await rejected(port.exec(sb, ["echo"], o)), "Invalid")).toBe(true);
    }
    expect(
      isPortError(
        await rejected(port.exec(sb, ["echo"], { cwd: "/etc", timeoutSec: 5 })),
        "Forbidden",
      ),
    ).toBe(true);
    expect(isPortError(await rejected(port.exec(sb, [], { timeoutSec: 5 })), "Invalid")).toBe(true);
  });

  it("caps each stream at 64 KiB and sets truncated", async () => {
    const { port } = build("podman", {}, (c) => {
      c.programs.big = () => ({ stdout: "x".repeat(SANDBOX_STREAM_MAX + 500), stderr: "e" });
    });
    const sb = await port.open(spec);
    const r = await port.exec(sb, ["big"], { timeoutSec: 5 });
    expect(Buffer.byteLength(r.stdout)).toBe(SANDBOX_STREAM_MAX);
    expect(r.stderr).toBe("e");
    expect(r.truncated).toBe(true);
  });

  it("kills the container on a timeout and allows only close afterwards", async () => {
    const { cli, port } = build("docker");
    const sb = await port.open(spec);
    const r = await port.exec(sb, ["sleep", "60"], { timeoutSec: 1 });
    expect(r).toMatchObject({ timedOut: true, exitCode: -1 });
    expect(cli.calls.at(-1)).toEqual(["docker", "kill", "ip-0123456789ab"]);
    expect(
      isPortError(await rejected(port.exec(sb, ["echo"], { timeoutSec: 1 })), "Conflict"),
    ).toBe(true);
    await port.close(sb);
    expect(cli.containers.size).toBe(0);
  });

  it("does not know an id that is not its own", async () => {
    const { cli, port } = build("docker");
    for (const ref of [
      { id: "someone-elses", kind: "container" },
      { id: "ip-0123456789ab", kind: "fake" },
    ]) {
      expect(
        isPortError(await rejected(port.exec(ref, ["echo"], { timeoutSec: 1 })), "Forbidden"),
      ).toBe(true);
      expect(isPortError(await rejected(port.close(ref)), "Forbidden")).toBe(true);
    }
    expect(cli.calls).toHaveLength(0);
  });
});

describe("files (D4)", () => {
  it("round-trips a file through a single-entry tar", async () => {
    const { cli, port } = build("podman");
    const sb = await port.open(spec);
    const bytes = new Uint8Array([0, 1, 2, 255, 254, 10, 13]);
    await port.putFile(sb, "/work/sub/data.bin", bytes, 0o600);
    expect(cli.calls.some((c) => c.slice(-3).join(" ") === "cp - ip-0123456789ab:/work/sub")).toBe(
      true,
    );
    expect(
      cli.calls.some((c) => c.join(" ").endsWith("exec ip-0123456789ab mkdir -p /work/sub")),
    ).toBe(true);
    expect([...(await port.getFile(sb, "/work/sub/data.bin"))]).toEqual([...bytes]);
  });

  it("confines paths to /work (Forbidden) and refuses .. and relative paths (Invalid)", async () => {
    const { port } = build("docker");
    const sb = await port.open(spec);
    const cases: [string, string][] = [
      ["/etc/passwd", "Forbidden"],
      ["/workshop/x", "Forbidden"],
      ["/work/../etc/passwd", "Invalid"],
      ["relative", "Invalid"],
    ];
    for (const [path, code] of cases) {
      expect(
        isPortError(await rejected(port.putFile(sb, path, new Uint8Array(1))), code as never),
      ).toBe(true);
      expect(isPortError(await rejected(port.getFile(sb, path)), code as never)).toBe(true);
    }
    expect(
      isPortError(await rejected(port.putFile(sb, "/work", new Uint8Array(1))), "Invalid"),
    ).toBe(true);
  });

  it("reports a missing file as NotFound and a file over 1 MiB as Invalid", async () => {
    const { port } = build("docker");
    const sb = await port.open(spec);
    expect(isPortError(await rejected(port.getFile(sb, "/work/none")), "NotFound")).toBe(true);
    expect(
      isPortError(
        await rejected(port.putFile(sb, "/work/big", new Uint8Array(SANDBOX_FILE_MAX + 1))),
        "Invalid",
      ),
    ).toBe(true);
  });

  it("packs and unpacks a tar, and refuses what is not one regular file", () => {
    const data = new TextEncoder().encode("hello");
    const tar = packTar("a.txt", data, 0o644);
    expect(tar.length % 512).toBe(0);
    expect(new TextDecoder().decode(unpackTar(tar, 10))).toBe("hello");
    expect(() => unpackTar(tar, 4)).toThrow(/too large/);
    expect(() => unpackTar(Buffer.alloc(1024), 10)).toThrow(/no such file/);
    const dir = Buffer.from(tar);
    dir.write("5", 156, "latin1");
    expect(() => unpackTar(dir, 10)).toThrow(/regular file/);
    expect(() => packTar("a/b", data, 0o644)).toThrow();
  });
});

describe("close and leftovers (D5)", () => {
  it("removes with rm -f; a second close is not an error", async () => {
    const { cli, port } = build("docker");
    const sb = await port.open(spec);
    await port.close(sb);
    expect(cli.calls.at(-1)).toEqual(["docker", "rm", "-f", "ip-0123456789ab"]);
    await port.close(sb);
  });

  it("lists leftovers by label, ignoring lines that are not its ids", async () => {
    const { cli, port } = build("podman");
    await port.open(spec);
    const mine = cli.containers.get("ip-0123456789ab");
    if (mine) cli.containers.set("not-ours", { ...mine, id: "not-ours" });
    expect(await port.listLeftovers()).toEqual([{ id: "ip-0123456789ab", kind: "container" }]);
    expect(cli.calls.at(-1)).toEqual([
      "podman",
      "ps",
      "-a",
      "--filter",
      "label=infra-plane.sandbox=1",
      "--format",
      "{{.Names}}",
    ]);
  });
});

describe("dialect", () => {
  it("is read from the CLI name or path", () => {
    expect(dialectOf("podman")).toBe("podman");
    expect(dialectOf("/usr/bin/podman")).toBe("podman");
    expect(dialectOf("docker")).toBe("docker");
    expect(dialectOf("/usr/local/bin/docker")).toBe("docker");
  });
});
