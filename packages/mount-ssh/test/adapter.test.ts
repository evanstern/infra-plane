import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createSshMountProbe, type SshSpawn } from "../src/index.js";
import { createSim, nfs, type SimHost } from "./sim.js";

const HOST = "app-01.example.internal";
const far = () => new Date(Date.now() + 5000);

const setup = (
  host: Partial<SimHost> = {},
  over: Partial<Parameters<typeof createSshMountProbe>[0]> = {},
) => {
  const state: SimHost = {
    mounts: new Map([
      ["/mnt/media", nfs()],
      ["/mnt/stale", nfs({ statRc: 124 })],
    ]),
    ...host,
  };
  const sim = createSim({ [HOST]: state });
  const probe = createSshMountProbe({
    name: "ssh-example",
    user: "infra-plane",
    keyFile: "/run/secrets/example-key",
    knownHostsFile: "/run/secrets/known_hosts",
    spawn: sim.spawn,
    ...over,
  });
  return { probe, sim, state };
};
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return (err as PortError).code;
};
const req = (mountPoint: string, mode: "rw" | "ro" = "rw") => ({ mountPoint, mode });

describe("the ssh command line", () => {
  it("is non-interactive, checks the host key against the known-hosts file, and uses the key", async () => {
    const { probe, sim } = setup();
    await probe.probe(HOST, [req("/mnt/media")], far());
    const call = sim.calls[0];
    expect(call?.file).toBe("ssh");
    const args = call?.args ?? [];
    const has = (a: string, b: string) => args.some((x, i) => x === a && args[i + 1] === b);
    expect(has("-o", "BatchMode=yes")).toBe(true);
    expect(has("-o", "StrictHostKeyChecking=yes")).toBe(true);
    expect(has("-o", "UserKnownHostsFile=/run/secrets/known_hosts")).toBe(true);
    expect(has("-o", "ConnectTimeout=5")).toBe(true);
    expect(has("-i", "/run/secrets/example-key")).toBe(true);
    expect(args.at(-2)).toBe(`infra-plane@${HOST}`);
  });

  it("runs one fixed findmnt then one bounded stat per mount, with the path single-quoted", async () => {
    const { probe, sim } = setup();
    await probe.probe(HOST, [req("/mnt/media"), req("/mnt/stale")], far());
    expect(sim.calls).toHaveLength(1);
    const command = sim.calls[0]?.args.at(-1) ?? "";
    expect(command.startsWith("findmnt -J -o TARGET,SOURCE,FSTYPE,OPTIONS")).toBe(true);
    expect(command).toContain("timeout 5 stat -f -c %T '/mnt/media'");
    expect(command).toContain("timeout 5 stat -f -c %T '/mnt/stale'");
  });

  it("takes the stat timeout and the connect timeout from options", async () => {
    const { probe, sim } = setup({}, { statTimeoutSec: 2, connectTimeoutSec: 3 });
    await probe.probe(HOST, [req("/mnt/media")], far());
    expect(sim.calls[0]?.args).toContain("ConnectTimeout=3");
    expect(sim.calls[0]?.args.at(-1)).toContain("timeout 2 stat");
  });

  it("bounds the process by the deadline", async () => {
    const { probe, sim } = setup();
    await probe.probe(HOST, [req("/mnt/media")], new Date(Date.now() + 3000));
    const t = sim.calls[0]?.timeoutMs ?? 0;
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThanOrEqual(3000);
  });

  it("puts no key material or secret on the command line", async () => {
    const { probe, sim } = setup();
    await probe.probe(HOST, [req("/mnt/media")], far());
    expect(JSON.stringify(sim.calls)).not.toMatch(/PRIVATE KEY|password/i);
  });
});

describe("input refusal, before any process starts", () => {
  it("refuses a host that is not a plain name", async () => {
    const { probe, sim } = setup();
    for (const bad of ["-oProxyCommand=x", "a b", "a;b", "", "host$(x)", "user@host"]) {
      expect(await codeOf(probe.probe(bad, [req("/mnt/media")], far()))).toBe("Invalid");
      expect(await codeOf(probe.remount(bad, "/mnt/media", far()))).toBe("Invalid");
    }
    expect(sim.calls).toHaveLength(0);
  });

  it("refuses unsafe mount points without spawning", async () => {
    const { probe, sim } = setup();
    for (const bad of ["", "mnt", "/mnt/a b", "/mnt/a'b", "/mnt/$(x)", "/mnt/a;b", "/mnt/../etc"]) {
      expect(await codeOf(probe.probe(HOST, [req(bad)], far()))).toBe("Invalid");
      expect(await codeOf(probe.remount(HOST, bad, far()))).toBe("Invalid");
    }
    expect(sim.calls).toHaveLength(0);
  });

  it("does not spawn for an empty request", async () => {
    const { probe, sim } = setup();
    expect(await probe.probe(HOST, [], far())).toEqual([]);
    expect(sim.calls).toHaveLength(0);
  });
});

describe("probe mapping", () => {
  it("reports source, fstype, latency and state per mount, in request order", async () => {
    const { probe } = setup();
    const out = await probe.probe(
      HOST,
      [req("/mnt/stale"), req("/mnt/media"), req("/mnt/absent")],
      far(),
    );
    expect(out.map((r) => [r.mountPoint, r.state])).toEqual([
      ["/mnt/stale", "stale"],
      ["/mnt/media", "ok"],
      ["/mnt/absent", "missing"],
    ]);
    expect(out[1]).toMatchObject({
      source: "nas.example.internal:/volume1/share",
      fstype: "nfs4",
      latencyMs: 4,
    });
    expect(out[0]?.latencyMs).toBeNull();
    expect(out[2]?.source).toBeNull();
  });

  it("treats a stat that fails for any reason as stale, not only the timeout kill", async () => {
    const { probe } = setup({ mounts: new Map([["/mnt/x", nfs({ statRc: 2 })]]) });
    expect((await probe.probe(HOST, [req("/mnt/x")], far()))[0]?.state).toBe("stale");
  });

  it("accepts a trailing slash on the requested mount point", async () => {
    const { probe } = setup();
    expect((await probe.probe(HOST, [req("/mnt/media/")], far()))[0]?.state).toBe("ok");
  });

  it("reads read-only from the mount options and compares it with the declared mode", async () => {
    const { probe } = setup({ mounts: new Map([["/mnt/ro", nfs({ options: "ro,relatime" })]]) });
    expect((await probe.probe(HOST, [req("/mnt/ro", "rw")], far()))[0]?.state).toBe("read-only");
    expect((await probe.probe(HOST, [req("/mnt/ro", "ro")], far()))[0]?.state).toBe("ok");
  });

  it("does not mistake an option that merely contains ro for read-only", async () => {
    const { probe } = setup({
      mounts: new Map([
        ["/mnt/m", nfs({ options: "rw,rsize=1048576,proto=tcp,errors=remount-ro" })],
      ]),
    });
    expect((await probe.probe(HOST, [req("/mnt/m", "rw")], far()))[0]?.state).toBe("ok");
  });

  it("finds a mount nested under a parent in findmnt's tree", async () => {
    const spawn: SshSpawn = async () => ({
      code: 0,
      stdout: `${JSON.stringify({
        filesystems: [
          {
            target: "/",
            source: "/dev/sda1",
            fstype: "ext4",
            options: "rw",
            children: [{ target: "/mnt/deep", source: "n:/x", fstype: "nfs4", options: "rw" }],
          },
        ],
      })}\n@@STAT /mnt/deep 0 7\n`,
      stderr: "",
      timedOut: false,
    });
    const probe = createSshMountProbe({
      name: "ssh-example",
      user: "u",
      keyFile: "/k",
      knownHostsFile: "/h",
      spawn,
    });
    expect((await probe.probe(HOST, [req("/mnt/deep")], far()))[0]).toMatchObject({
      state: "ok",
      latencyMs: 7,
    });
  });
});

describe("host failures", () => {
  it("maps ssh exit 255 to unreachable for every requested mount, without throwing", async () => {
    const { probe } = setup({ down: true });
    const out = await probe.probe(HOST, [req("/mnt/media"), req("/mnt/stale")], far());
    expect(out.map((r) => r.state)).toEqual(["unreachable", "unreachable"]);
  });

  it("maps a timed-out process to unreachable", async () => {
    const spawn: SshSpawn = async () => ({ code: null, stdout: "", stderr: "", timedOut: true });
    const probe = createSshMountProbe({
      name: "ssh-example",
      user: "u",
      keyFile: "/k",
      knownHostsFile: "/h",
      spawn,
    });
    expect((await probe.probe(HOST, [req("/mnt/media")], far()))[0]?.state).toBe("unreachable");
  });

  it("maps a spawn that cannot start to Unreachable", async () => {
    const spawn: SshSpawn = async () => {
      throw new Error("spawn ssh ENOENT");
    };
    const probe = createSshMountProbe({
      name: "ssh-example",
      user: "u",
      keyFile: "/k",
      knownHostsFile: "/h",
      spawn,
    });
    expect(await codeOf(probe.probe(HOST, [req("/mnt/media")], far()))).toBe("Unreachable");
  });

  it("maps a refused key or a host-key mismatch to Forbidden", async () => {
    for (const msg of [
      "infra-plane@app-01: Permission denied (publickey).",
      "Host key verification failed.",
    ]) {
      const { probe } = setup({ sshError: msg });
      expect(await codeOf(probe.probe(HOST, [req("/mnt/media")], far()))).toBe("Forbidden");
    }
  });

  it("maps output that is not findmnt's to Invalid", async () => {
    const { probe } = setup({ garbage: true });
    expect(await codeOf(probe.probe(HOST, [req("/mnt/media")], far()))).toBe("Invalid");
  });

  it("does not echo the host's stderr into a message", async () => {
    const { probe } = setup({ sshError: "Permission denied (publickey). secret-detail" });
    const err = (await probe.probe(HOST, [req("/mnt/media")], far()).then(
      () => null,
      (e: unknown) => e,
    )) as PortError;
    expect(err.message).not.toContain("secret-detail");
  });
});

describe("remount", () => {
  it("runs one narrow sudo command with the path single-quoted, and the mount probes ok after", async () => {
    const { probe, sim } = setup();
    await probe.remount(HOST, "/mnt/stale", far());
    expect(sim.calls).toHaveLength(1);
    expect(sim.calls[0]?.args.at(-1)).toBe(
      "sudo -n /usr/local/sbin/infra-plane-remount '/mnt/stale'",
    );
    expect((await probe.probe(HOST, [req("/mnt/stale")], far()))[0]?.state).toBe("ok");
  });

  it("takes the script path from an option", async () => {
    const { probe, sim } = setup({}, { remountScript: "/opt/example/remount" });
    await probe.remount(HOST, "/mnt/media", far());
    expect(sim.calls[0]?.args.at(-1)).toBe("sudo -n /opt/example/remount '/mnt/media'");
  });

  it("declares the remount capability, and not when the option turns it off", () => {
    expect(setup().probe.capabilities().remount).toBe(true);
    expect(setup({}, { remount: false }).probe.capabilities().remount).toBe(false);
  });

  it("throws Unsupported when remount is off, without spawning", async () => {
    const { probe, sim } = setup({}, { remount: false });
    expect(await codeOf(probe.remount(HOST, "/mnt/media", far()))).toBe("Unsupported");
    expect(sim.calls).toHaveLength(0);
  });

  it("maps sudo refusing the command to Forbidden", async () => {
    const { probe } = setup({ remountRc: 1, remountStderr: "sudo: a password is required" });
    expect(await codeOf(probe.remount(HOST, "/mnt/media", far()))).toBe("Forbidden");
  });

  it("maps a script that fails to Unreachable, with its exit code", async () => {
    const { probe } = setup({ remountRc: 32, remountStderr: "mount failed" });
    const err = (await probe.remount(HOST, "/mnt/media", far()).then(
      () => null,
      (e: unknown) => e,
    )) as PortError;
    expect(err.code).toBe("Unreachable");
    expect(err.message).toContain("32");
  });

  it("maps an unreachable host to Unreachable", async () => {
    const { probe } = setup({ down: true });
    expect(await codeOf(probe.remount(HOST, "/mnt/media", far()))).toBe("Unreachable");
  });
});
