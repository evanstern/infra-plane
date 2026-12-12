// Spec 082 T001: the SSH archive adapter against a simulated drill host. The command sequence
// (SC-003): space check, folder and marker, copy, hash, list, unpack, checks, guarded remove. And
// that nothing unpacks a refused archive (SC-004) and nothing removes outside the base or without
// the marker.
import { createHash } from "node:crypto";
import { type DrillArchiveStore, type DrillBackup, isPortError } from "@infra-plane/core";
import type { ExecRequest } from "@infra-plane/host-ssh";
import { describe, expect, it } from "vitest";
import { createArchiveSshDrillTarget } from "../src/index.js";
import { createSimHost, type SimOptions } from "./fixtures/sim-host.js";

const BASE = "/var/tmp/infra-plane-drills";
const BYTES = [Buffer.from("first chunk of the archive "), Buffer.from("second chunk")];
const SIZE = BYTES.reduce((n, b) => n + b.length, 0);
const SHA = createHash("sha256").update(Buffer.concat(BYTES)).digest("hex");
const later = () => new Date(Date.now() + 60_000);

const backup = (file = "photos-2026-12-02.tar.gz", over: Partial<DrillBackup> = {}): DrillBackup =>
  ({
    kind: "archive",
    id: `photos/${file}`,
    service: "photos",
    file,
    sizeBytes: SIZE,
    sha256: SHA,
    ...over,
  }) as DrillBackup;

const TAR_OK = [
  "drwxr-xr-x app/app 0 2026-12-01 10:00 data/",
  "-rw-r--r-- app/app 12 2026-12-01 10:00 data/db.sqlite",
].join("\n");

const make = (sim: Partial<SimOptions> = {}, archives?: Partial<DrillArchiveStore>) => {
  const host = createSimHost({
    base: BASE,
    listing: TAR_OK,
    tree: { "data/db.sqlite": "database" },
    ...sim,
  });
  const exec = async (req: ExecRequest) => {
    const chunks: Buffer[] = [];
    if (typeof req.stdin === "string") chunks.push(Buffer.from(req.stdin));
    else if (req.stdin !== null) for await (const c of req.stdin) chunks.push(Buffer.from(c));
    const r = host.run(req.command, Buffer.concat(chunks));
    return { stdout: r.stdout, stderr: r.stderr, code: r.code };
  };
  const port = createArchiveSshDrillTarget({
    host: "vm:9001",
    base: BASE,
    hosts: [
      {
        entity: "vm:9001",
        address: "drill.example.internal",
        port: 22,
        user: "ip-drill",
        privateKey: "KEY",
        knownHosts: ["x"],
      },
    ],
    archives: {
      describe: async () => ({ sizeBytes: SIZE, sha256: SHA }),
      open: async function* () {
        for (const b of BYTES) yield b;
      },
      ...archives,
    },
    exec,
  });
  return { host, port };
};

const F = `${BASE}/drill-plan-7`;
const checks = [
  { kind: "unpack" },
  { kind: "file", path: "/data/db.sqlite" },
  { kind: "command", argv: ["ls", "data"], retrySec: 0 },
] as const;

describe("the command sequence (SC-003)", () => {
  it("checks space, makes the folder and marker, copies, hashes, lists, unpacks, checks and removes", async () => {
    const { host, port } = make();
    const t = await port.prepare(backup(), { planId: "plan-7" });
    expect(t).toEqual({ id: "drill-plan-7", label: "scratch folder on vm:9001" });
    await port.start(t);
    const results = await port.probe(t, checks, later());
    expect(results.map((r) => r.status)).toEqual(["passed", "passed", "passed"]);
    await port.teardown(t);
    expect(host.commands).toEqual([
      `df -Pk -- '${BASE}'`,
      `mkdir -- '${F}' && printf '%s\\n' 'infra-plane restore drill, plan plan-7. Throwaway: safe to delete.' > '${F}/.infra-plane-drill' && mkdir -- '${F}/root'`,
      `cat > '${F}/photos-2026-12-02.tar.gz'`,
      `sha256sum -- '${F}/photos-2026-12-02.tar.gz'`,
      `tar --quoting-style=escape -tvzf '${F}/photos-2026-12-02.tar.gz'`,
      `tar -xzf '${F}/photos-2026-12-02.tar.gz' -C '${F}/root' --no-same-owner --no-same-permissions`,
      `test -f '${F}/.infra-plane-drill'`,
      `realpath -- '${F}/root'`,
      `realpath -e -- '${F}/root/data/db.sqlite'`,
      `test -f '${F}/root/data/db.sqlite'`,
      `cd '${F}/root' && exec 'ls' 'data'`,
      `if [ ! -e '${F}' ]; then echo gone; elif [ -f '${F}/.infra-plane-drill' ]; then rm -rf -- '${F}' && echo removed; else echo unmarked; fi`,
    ]);
    expect(host.folders.size).toBe(0);
  });

  it("the only remove is the guarded one", async () => {
    const { host, port } = make();
    const t = await port.prepare(backup(), { planId: "plan-7" });
    await port.probe(t, checks, later());
    await port.teardown(t);
    const removes = host.commands.filter((c) => /\brm\b/.test(c));
    expect(removes).toHaveLength(1);
    expect(removes[0]).toContain(`-f '${F}/.infra-plane-drill' ]; then rm -rf -- '${F}' &&`);
  });
});

describe("prepare", () => {
  it("refuses with Conflict when free space is under twice the archive, before any folder exists", async () => {
    // 2 x 39 bytes needs 1 KiB rounded up; give less.
    const { host, port } = make({ freeKiB: 0 });
    const err = await port.prepare(backup(), { planId: "plan-7" }).catch((e: unknown) => e);
    expect(isPortError(err, "Conflict")).toBe(true);
    expect((err as Error).message).toContain("not enough space on the drill host");
    expect(host.commands).toHaveLength(1);
    expect(host.folders.size).toBe(0);
  });

  it("accepts exactly twice the size", async () => {
    const { port } = make({ freeKiB: 1 });
    await expect(port.prepare(backup(), { planId: "plan-7" })).resolves.toBeTruthy();
  });

  it("an archive that changed in transit fails the unpack check and is never listed or unpacked", async () => {
    const { host, port } = make({ corrupt: true });
    const t = await port.prepare(backup(), { planId: "plan-7" });
    const results = await port.probe(t, checks, later());
    expect(results.map((r) => r.status)).toEqual(["failed", "not-run", "not-run"]);
    expect(results[0]?.detail).toContain("archive changed in transit");
    expect(host.commands.some((c) => c.startsWith("tar "))).toBe(false);
    await port.teardown(t);
    expect(host.folders.size).toBe(0);
  });

  it("a refused entry is never unpacked, and the check names it (SC-004)", async () => {
    const { host, port } = make({
      listing: `${TAR_OK}\n-rw-r--r-- app/app 12 2026-12-01 10:00 ../etc/passwd`,
    });
    const t = await port.prepare(backup(), { planId: "plan-7" });
    const [unpack, file] = await port.probe(t, checks, later());
    expect(unpack?.status).toBe("failed");
    expect(unpack?.detail).toContain("../etc/passwd");
    expect(file?.status).toBe("not-run");
    expect(host.commands.filter((c) => c.startsWith("tar "))).toHaveLength(1); // the listing only
    await port.teardown(t);
  });

  it("a tool missing on the host fails the unpack check, naming it", async () => {
    const { port } = make({ missing: ["tar"] });
    const t = await port.prepare(backup(), { planId: "plan-7" });
    const [unpack] = await port.probe(t, checks, later());
    expect(unpack?.status).toBe("failed");
    expect(unpack?.detail).toContain("tar");
    expect(unpack?.detail).toContain("not found on the drill host");
  });

  it("refuses a format no driver reads, before touching the host", async () => {
    const { host, port } = make();
    const err = await port.prepare(backup("a.7z"), { planId: "plan-7" }).catch((e: unknown) => e);
    expect(isPortError(err, "Invalid")).toBe(true);
    expect(host.commands).toEqual([]);
  });

  it("refuses a file name or plan id that is not path safe", async () => {
    const { host, port } = make();
    for (const [file, planId] of [
      ["a b.tar.gz", "p"],
      ["../a.tar.gz", "p"],
      ["a.tar.gz", "p/../.."],
      ["a.tar.gz", "p q"],
    ] as const) {
      const err = await port.prepare(backup(file), { planId }).catch((e: unknown) => e);
      expect(isPortError(err, "Invalid")).toBe(true);
    }
    expect(host.commands).toEqual([]);
  });

  it("a second drill of the same plan is a Conflict", async () => {
    const { port } = make();
    await port.prepare(backup(), { planId: "plan-7" });
    const err = await port.prepare(backup(), { planId: "plan-7" }).catch((e: unknown) => e);
    expect(isPortError(err, "Conflict")).toBe(true);
  });

  it("removes its own folder, guarded, when the copy fails", async () => {
    const { host, port } = make({ failCopy: true });
    const err = await port.prepare(backup(), { planId: "plan-7" }).catch((e: unknown) => e);
    expect(isPortError(err, "Unreachable")).toBe(true);
    expect(host.folders.size).toBe(0);
    expect(host.commands.at(-1)).toContain(`then rm -rf -- '${F}'`);
  });
});

describe("probe", () => {
  const probeOne = async (sim: Partial<SimOptions>, check: object) => {
    const { port } = make(sim);
    const t = await port.prepare(backup(), { planId: "plan-7" });
    const [r] = await port.probe(t, [check as never], later());
    return r;
  };

  it("takes an absolute path relative to the root", async () => {
    expect((await probeOne({}, { kind: "file", path: "/data/db.sqlite" }))?.status).toBe("passed");
    expect((await probeOne({}, { kind: "file", path: "data/db.sqlite" }))?.status).toBe("passed");
  });

  it("fails a missing file, and compares a declared checksum", async () => {
    expect((await probeOne({}, { kind: "file", path: "/data/none" }))?.status).toBe("failed");
    const sha = createHash("sha256").update("database").digest("hex");
    expect(
      (await probeOne({}, { kind: "file", path: "/data/db.sqlite", sha256: sha }))?.status,
    ).toBe("passed");
    const bad = await probeOne(
      {},
      { kind: "file", path: "/data/db.sqlite", sha256: "0".repeat(64) },
    );
    expect(bad?.status).toBe("failed");
    expect(bad?.detail).toContain("checksum differs");
  });

  it("a path that escapes the root after resolution fails the check", async () => {
    const r = await probeOne(
      { links: { "data/out": "/etc/passwd" } },
      { kind: "file", path: "/data/out" },
    );
    expect(r?.status).toBe("failed");
    expect(r?.detail).toContain("escapes the unpacked root");
    const dots = await probeOne({}, { kind: "file", path: "/../../etc/passwd" });
    expect(dots?.status).toBe("failed");
  });

  it("runs a command in the root as the drill account and maps its exit", async () => {
    expect((await probeOne({}, { kind: "command", argv: ["ls", "data"] }))?.status).toBe("passed");
    expect((await probeOne({}, { kind: "command", argv: ["false"], retrySec: 0 }))?.status).toBe(
      "failed",
    );
    const nf = await probeOne({}, { kind: "command", argv: ["nosuch"], retrySec: 0 });
    expect(nf?.status).toBe("failed");
  });

  it("does not run a check kind it cannot run", async () => {
    const r = await probeOne({}, { kind: "http", url: "http://localhost/" });
    expect(r?.status).toBe("failed");
    expect(r?.detail).toContain("not supported");
  });
});

describe("guarded teardown and leftovers", () => {
  it("refuses a target outside the base or off the id shape, running nothing", async () => {
    const { host, port } = make();
    for (const id of ["../etc", "drill-x/../..", "drill-a/b", "/etc", "plan-7", "drill-", ""]) {
      const err = await port.teardown({ id, label: "x" }).catch((e: unknown) => e);
      expect(isPortError(err, "Forbidden")).toBe(true);
    }
    expect(host.commands).toEqual([]);
  });

  it("refuses a folder without the marker, and removes nothing", async () => {
    const { host, port } = make({ unmarked: ["drill-foreign"] });
    const err = await port.teardown({ id: "drill-foreign", label: "x" }).catch((e: unknown) => e);
    expect(isPortError(err, "Forbidden")).toBe(true);
    expect(host.folders.has("drill-foreign")).toBe(true);
  });

  it("a folder already gone is not an error", async () => {
    const { port } = make();
    await expect(port.teardown({ id: "drill-gone", label: "x" })).resolves.toBeUndefined();
  });

  it("lists marked folders with their host, and none outside", async () => {
    const { port } = make({ unmarked: ["drill-foreign"] });
    await port.prepare(backup(), { planId: "plan-7" });
    expect(await port.listLeftovers()).toEqual([
      { id: "drill-plan-7", label: "scratch folder drill-plan-7 on vm:9001" },
    ]);
  });
});

describe("the pool", () => {
  it("refuses a bad base at construction", () => {
    for (const base of ["/", "/srv", "srv/x", "/srv/../x"]) {
      expect(() =>
        createArchiveSshDrillTarget({
          host: "vm:9001",
          base,
          hosts: [],
          archives: { describe: async () => null, open: async function* () {} },
        }),
      ).toThrow(/IP_DRILL_ARCHIVE_BASE/);
    }
  });

  it("says where it runs and what it can do", () => {
    const { port } = make();
    expect(port.location()).toEqual({ host: "vm:9001", base: BASE });
    expect(port.capabilities()).toEqual({
      sources: ["archive"],
      checks: ["unpack", "file", "command"],
      exec: true,
    });
  });

  it("a host with no drill target is Forbidden, not a guess", async () => {
    const port = createArchiveSshDrillTarget({
      host: "vm:9001",
      base: BASE,
      hosts: [],
      archives: { describe: async () => null, open: async function* () {} },
    });
    const err = await port.prepare(backup(), { planId: "plan-7" }).catch((e: unknown) => e);
    expect(isPortError(err, "Forbidden")).toBe(true);
    expect((err as Error).message).toContain("vm:9001");
  });
});
