import { isPortError, SANDBOX_FILE_MAX, SANDBOX_STREAM_MAX } from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildVmConfig,
  createFirecrackerSandbox,
  type FirecrackerSandboxOptions,
} from "../src/index.js";
import { createFakeHost, type FakeHost } from "./fixtures/fake-host.js";

const kernel = "/srv/example/fc/vmlinux";
const rootfs = "/srv/example/fc/base.ext4";
const workdir = "/srv/example/fc/run";
const ID = "ip-0123456789ab";
const spec = {
  image: "firecracker-base",
  cpu: 2,
  memoryMb: 768,
  diskMb: 300,
  network: "none" as const,
  idleSec: 600,
  labels: {},
};
const hosts: FakeHost[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.cleanup();
});

const build = (extra: Partial<FirecrackerSandboxOptions> = {}) => {
  const host = createFakeHost({ kernel, rootfs });
  hosts.push(host);
  const sleeps: number[] = [];
  const port = createFirecrackerSandbox({
    kernel,
    rootfs,
    workdir,
    uid: 20000,
    gid: 20001,
    host,
    newId: () => ID,
    clock: () => new Date("2026-01-01T00:00:00Z"),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...extra,
  });
  return { host, port, sleeps };
};

const rejected = async (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

const jailRoot = `${workdir}/${ID}/jail/firecracker/${ID}/root`;
const directRoot = `${workdir}/${ID}/root`;

describe("open", () => {
  it("builds the jailed VM with exact config and host commands", async () => {
    const { host, port } = build();
    const sb = await port.open(spec);
    expect(sb).toMatchObject({
      id: ID,
      kind: "firecracker",
      image: "firecracker-base",
      openedAt: "2026-01-01T00:00:00.000Z",
      limits: { cpu: 2, memoryMb: 768, diskMb: 300 },
    });
    expect(host.files.get(`${jailRoot}/config.json`)).toBe(
      buildVmConfig({
        kernelPath: "/kernel",
        rootfsPath: "/rootfs.ext4",
        scratchPath: "/scratch.ext4",
        udsPath: "/v.sock",
        cpu: 2,
        memoryMb: 768,
      }),
    );
    expect(JSON.parse(host.files.get(`${jailRoot}/config.json`) ?? "")).toEqual({
      "boot-source": {
        kernel_image_path: "/kernel",
        boot_args: "console=ttyS0 reboot=k panic=1 pci=off",
      },
      drives: [
        {
          drive_id: "rootfs",
          path_on_host: "/rootfs.ext4",
          is_root_device: true,
          is_read_only: true,
        },
        {
          drive_id: "scratch",
          path_on_host: "/scratch.ext4",
          is_root_device: false,
          is_read_only: false,
        },
      ],
      "machine-config": { vcpu_count: 2, mem_size_mib: 768 },
      vsock: { guest_cid: 3, uds_path: "/v.sock" },
    });
    expect(host.calls.slice(0, 11)).toEqual([
      ["mkdir", "-p", jailRoot],
      ["sh", "-c", 'cat > "$1"', "sh", `${workdir}/${ID}/infra-plane-sandbox`],
      ["cp", "--reflink=auto", rootfs, `${jailRoot}/rootfs.ext4`],
      ["cp", "--reflink=auto", kernel, `${jailRoot}/kernel`],
      ["truncate", "-s", "300M", `${jailRoot}/scratch.ext4`],
      ["mkfs.ext4", "-q", `${jailRoot}/scratch.ext4`],
      ["sh", "-c", 'cat > "$1"', "sh", `${jailRoot}/config.json`],
      ["chown", "-R", "20000:20001", jailRoot],
      [
        "jailer",
        "--id",
        ID,
        "--exec-file",
        "firecracker",
        "--uid",
        "20000",
        "--gid",
        "20001",
        "--chroot-base-dir",
        `${workdir}/${ID}/jail`,
        "--daemonize",
        "--",
        "--no-api",
        "--config-file",
        "/config.json",
      ],
      ["cat", `${jailRoot}/firecracker.pid`],
      ["sh", "-c", 'cat > "$1"', "sh", `${workdir}/${ID}/pid`],
    ]);
    expect(host.files.get(`${workdir}/${ID}/pid`)).toBe("1001\n");
  });

  it("starts firecracker directly with the jailer off, and gives it no network device", async () => {
    const { host, port } = build({ useJailer: false });
    await port.open(spec);
    const cfg = JSON.parse(host.files.get(`${directRoot}/config.json`) ?? "") as Record<
      string,
      unknown
    >;
    expect(cfg).not.toHaveProperty("network-interfaces");
    expect(cfg["boot-source"]).toMatchObject({ kernel_image_path: kernel });
    expect(host.calls).toContainEqual([
      "sh",
      "-c",
      'nohup "$@" >/dev/null 2>&1 </dev/null & echo $!',
      "sh",
      "firecracker",
      "--no-api",
      "--config-file",
      `${directRoot}/config.json`,
    ]);
    expect(host.calls.some((c) => c[0] === "jailer" || c[0] === "chown")).toBe(false);
    expect(
      host.calls.some((c) => c[1] === "--reflink=auto" && c[3] === `${directRoot}/kernel`),
    ).toBe(false);
  });

  it("waits for a slow boot and gives up after 10 seconds, leaving nothing behind", async () => {
    const slow = build();
    slow.host.nextBootPings = 5;
    await slow.port.open(spec);
    expect(slow.sleeps).toHaveLength(5);

    const dead = build();
    dead.host.nextBootPings = 1000;
    const err = await rejected(dead.port.open(spec));
    expect(isPortError(err, "Unreachable")).toBe(true);
    expect(String(err)).toContain("docs/sandbox/firecracker.md");
    expect(dead.sleeps).toHaveLength(20);
    expect([...dead.host.files.keys()].filter((k) => k.startsWith(workdir))).toEqual([]);
    expect([...dead.host.vms.values()].every((v) => !v.running)).toBe(true);
  });

  it("refuses an unknown image, a network and limits above the adapter's", async () => {
    const { port } = build({ maxCpu: 2 });
    expect(isPortError(await rejected(port.open({ ...spec, image: "x" })), "Invalid")).toBe(true);
    expect(
      isPortError(
        await rejected(port.open({ ...spec, network: { allow: ["a.example.internal"] } })),
        "Invalid",
      ),
    ).toBe(true);
    expect(isPortError(await rejected(port.open({ ...spec, cpu: 3 })), "Invalid")).toBe(true);
    expect(port.capabilities()).toMatchObject({ network: "none", images: ["firecracker-base"] });
  });

  it("refuses the jailer without unprivileged ids", () => {
    const host = createFakeHost({ kernel, rootfs });
    hosts.push(host);
    expect(() => createFirecrackerSandbox({ kernel, rootfs, workdir, host })).toThrow(/UID/);
  });
});

describe("exec and files", () => {
  const opened = async (extra: Partial<FirecrackerSandboxOptions> = {}) => {
    const b = build(extra);
    return { ...b, sb: await b.port.open(spec) };
  };

  it("keeps odd bytes intact in both directions", async () => {
    const { port, sb } = await opened();
    const odd = "line1\n'q'\"\n\\$x\n";
    const r = await port.exec(sb, ["sh", "-c", 'printf %s "$1"', "sh", odd], {
      timeoutSec: 10,
      cwd: "/work",
    });
    expect(r.stdout).toBe(odd);
    const bytes = Uint8Array.from([0, 255, 10, 34, 39]);
    await port.putFile(sb, "/work/a/b.bin", bytes, 0o640);
    expect([...(await port.getFile(sb, "/work/a/b.bin"))]).toEqual([...bytes]);
  });

  it("returns a timed-out command as a result and the sandbox stays usable", async () => {
    const { port, sb } = await opened();
    const r = await port.exec(sb, ["sleep", "30"], { timeoutSec: 1 });
    expect(r).toEqual({ exitCode: -1, stdout: "", stderr: "", timedOut: true, truncated: false });
    expect((await port.exec(sb, ["echo", "again"], { timeoutSec: 5 })).stdout).toBe("again\n");
  });

  it("cuts a stream at 64 KiB and marks it", async () => {
    const { port, sb } = await opened();
    const r = await port.exec(sb, ["sh", "-c", "head -c 100000 /dev/zero | tr '\\0' a"], {
      timeoutSec: 10,
    });
    expect(r.stdout.length).toBe(SANDBOX_STREAM_MAX);
    expect(r.truncated).toBe(true);
  });

  it("enforces the 1 MiB file caps", async () => {
    // The fake host answers MiB-sized transfers from memory (see FakeHost.bulk), not through the
    // shell agent; the cap checks below are the adapter's and the protocol decoder's.
    const { port, sb, host } = await opened();
    await port.putFile(sb, "/work/max", new Uint8Array(SANDBOX_FILE_MAX));
    expect((await port.getFile(sb, "/work/max")).length).toBe(SANDBOX_FILE_MAX);

    // An over-cap put is refused before anything is encoded or sent.
    const sent = host.requests.length;
    expect(
      isPortError(
        await rejected(port.putFile(sb, "/work/big", new Uint8Array(SANDBOX_FILE_MAX + 1))),
        "Invalid",
      ),
    ).toBe(true);
    expect(host.requests.length).toBe(sent);

    // An over-cap file in the guest is refused on read.
    host.bulk.set("/work/over", new Uint8Array(SANDBOX_FILE_MAX + 1));
    expect(isPortError(await rejected(port.getFile(sb, "/work/over")), "Invalid")).toBe(true);
  });

  it("confines paths and working directories to /work", async () => {
    const { port, sb } = await opened();
    expect(isPortError(await rejected(port.getFile(sb, "/etc/passwd")), "Forbidden")).toBe(true);
    expect(
      isPortError(await rejected(port.putFile(sb, "/work/../etc/x", new Uint8Array(1))), "Invalid"),
    ).toBe(true);
    expect(
      isPortError(await rejected(port.putFile(sb, "/work", new Uint8Array(1))), "Invalid"),
    ).toBe(true);
    expect(
      isPortError(
        await rejected(port.exec(sb, ["pwd"], { timeoutSec: 5, cwd: "/tmp" })),
        "Forbidden",
      ),
    ).toBe(true);
    expect(
      isPortError(
        await rejected(port.exec(sb, ["pwd"], { timeoutSec: 5, cwd: "relative" })),
        "Invalid",
      ),
    ).toBe(true);
    expect(isPortError(await rejected(port.exec(sb, [], { timeoutSec: 5 })), "Invalid")).toBe(true);
    expect(
      isPortError(
        await rejected(port.exec(sb, ["env"], { timeoutSec: 5, env: { "A B": "x" } })),
        "Invalid",
      ),
    ).toBe(true);
  });

  it("refuses ids it did not generate, so no other directory can be named", async () => {
    const { port } = build();
    for (const id of ["../etc", "ip-0123456789abc", "other"]) {
      const err = await rejected(port.close({ id, kind: "firecracker" }));
      expect(isPortError(err, "Forbidden")).toBe(true);
    }
    expect(
      isPortError(await rejected(port.close({ id: ID, kind: "container" })), "Forbidden"),
    ).toBe(true);
  });

  it("kills the VM when the agent hangs, then refuses everything but close", async () => {
    const { host, port } = build();
    const sb = await port.open(spec);
    const vm = [...host.vms.values()][0];
    if (vm) vm.hang = true;
    expect(
      isPortError(await rejected(port.exec(sb, ["true"], { timeoutSec: 1 })), "Unreachable"),
    ).toBe(true);
    expect([...host.vms.values()][0]?.running).toBe(false);
    expect(
      isPortError(await rejected(port.exec(sb, ["true"], { timeoutSec: 1 })), "Conflict"),
    ).toBe(true);
    await port.close(sb);
    expect(isPortError(await rejected(port.getFile(sb, "/work/x")), "NotFound")).toBe(true);
  });
});

describe("close and leftovers", () => {
  it("stops the VM with TERM and removes the directory", async () => {
    const { host, port } = build();
    const sb = await port.open(spec);
    await port.close(sb);
    expect(host.calls).toContainEqual(["kill", "-TERM", "1001"]);
    expect(host.calls.some((c) => c[1] === "-KILL")).toBe(false);
    expect(host.calls.at(-1)).toEqual(["rm", "-rf", `${workdir}/${ID}`]);
    expect([...host.files.keys()].filter((k) => k.startsWith(workdir))).toEqual([]);
    await port.close(sb);
  });

  it("sends KILL when TERM is ignored for 5 seconds", async () => {
    const { host, port, sleeps } = build();
    host.nextIgnoreTerm = true;
    const sb = await port.open(spec);
    sleeps.length = 0;
    await port.close(sb);
    expect(sleeps).toHaveLength(10);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(5000);
    expect(host.calls).toContainEqual(["kill", "-KILL", "1001"]);
    expect([...host.vms.values()]).toHaveLength(0);
  });

  it("lists only directories that carry the marker and an id of the right shape", async () => {
    const { host, port } = build();
    await port.open(spec);
    host.files.set(`${workdir}/not-an-id/infra-plane-sandbox`, "1\n");
    host.files.set(`${workdir}/ip-aaaaaaaaaaaa/other`, "1\n");
    expect(await port.listLeftovers()).toEqual([{ id: ID, kind: "firecracker" }]);
  });
});

describe("start-up check", () => {
  const refusal = async (
    mutate: (h: FakeHost) => void,
    extra: Partial<FirecrackerSandboxOptions> = {},
  ) => {
    const { host, port } = build(extra);
    mutate(host);
    const err = await rejected(port.startupCheck());
    expect(isPortError(err, "Invalid")).toBe(true);
    expect(String((err as Error).message)).toContain("docs/sandbox/firecracker.md");
    return String((err as Error).message);
  };

  it("passes on a good host and shows the version and the jailer in the detail", async () => {
    const { port } = build();
    expect(port.detail()).toContain("not checked yet");
    await port.startupCheck();
    expect(port.detail()).toBe("firecracker 1.7.0, jailer on");
    const off = build({ useJailer: false });
    await off.port.startupCheck();
    expect(off.port.detail()).toBe("firecracker 1.7.0, jailer off");
  });

  it("refuses a host without KVM, binaries, socat, kernel or rootfs, naming the page", async () => {
    expect(
      await refusal((h) => {
        h.kvm = false;
      }),
    ).toContain("/dev/kvm");
    expect(
      await refusal((h) => {
        delete h.versions.firecracker;
      }),
    ).toContain("firecracker");
    expect(
      await refusal((h) => {
        delete h.versions.jailer;
      }),
    ).toContain("jailer");
    expect(
      await refusal((h) => {
        h.socat = false;
      }),
    ).toContain("socat");
    expect(
      await refusal((h) => {
        h.files.delete(kernel);
      }),
    ).toContain("kernel");
    expect(
      await refusal((h) => {
        h.files.delete(rootfs);
      }),
    ).toContain("root filesystem");
  });

  it("does not need the jailer binary when it is off", async () => {
    const { host, port } = build({ useJailer: false });
    delete host.versions.jailer;
    await port.startupCheck();
  });
});
