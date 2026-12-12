import { createHash } from "node:crypto";
import { type DrillVmBackup, isPortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import {
  createFakeDrillTarget,
  FAKE_DRILL_BACKUPS,
  FAKE_DRILL_POOL,
  FAKE_EXEC_MISSING,
  fakeExit,
} from "../src/index.js";

const later = () => new Date(Date.now() + 60_000);
const backup = (id: string): DrillVmBackup => ({
  kind: "hypervisor-vm",
  id,
  vmid: 9001,
  node: "node-a",
  storage: "backups",
});
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const CONFIG = { kind: "file", path: "/etc/app/app.conf" } as const;

describe("fake drill target", () => {
  it("passes the drill of the passing VM, including a hash check", async () => {
    const port = createFakeDrillTarget();
    const t = await port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "p1" });
    await port.start(t);
    const res = await port.probe(
      t,
      [{ kind: "boot" }, { kind: "agent" }, CONFIG, { ...CONFIG, sha256: sha("demo content") }],
      later(),
    );
    expect(res.map((r) => r.status)).toEqual(["passed", "passed", "passed", "passed"]);
    await port.teardown(t);
    expect(await port.listLeftovers()).toEqual([]);
  });

  it("fails a missing file and a wrong hash, and names the path", async () => {
    const port = createFakeDrillTarget();
    const t = await port.prepare(backup(FAKE_DRILL_BACKUPS.missingFile), { planId: "p2" });
    await port.start(t);
    const res = await port.probe(
      t,
      [{ kind: "boot" }, { kind: "agent" }, CONFIG, { kind: "file", path: "/var/db/app.db" }],
      later(),
    );
    expect(res.map((r) => r.status)).toEqual(["passed", "passed", "failed", "passed"]);
    expect(res[2]?.detail).toContain("/etc/app/app.conf");
    const wrong = await port.probe(
      t,
      [{ kind: "file", path: "/var/db/app.db", sha256: sha("other") }],
      later(),
    );
    expect(wrong[0]?.status).toBe("failed");
  });

  it("fails the agent check and does not run file checks when the guest agent is silent", async () => {
    const port = createFakeDrillTarget();
    const t = await port.prepare(backup(FAKE_DRILL_BACKUPS.noAgent), { planId: "p3" });
    await port.start(t);
    const res = await port.probe(t, [{ kind: "boot" }, { kind: "agent" }, CONFIG], later());
    expect(res.map((r) => r.status)).toEqual(["passed", "failed", "not-run"]);
  });

  it("fails boot on a target that was never started", async () => {
    const port = createFakeDrillTarget();
    const t = await port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "p4" });
    const res = await port.probe(t, [{ kind: "boot" }, { kind: "agent" }], later());
    expect(res.map((r) => r.status)).toEqual(["failed", "not-run"]);
  });

  it("fails a teardown on the teardown-failure VM and lists it as a leftover", async () => {
    const port = createFakeDrillTarget();
    const t = await port.prepare(backup(FAKE_DRILL_BACKUPS.teardownFails), { planId: "p5" });
    await port.start(t);
    await expect(port.teardown(t)).rejects.toSatisfy((e: unknown) => isPortError(e));
    expect((await port.listLeftovers()).map((x) => x.id)).toEqual([t.id]);
  });

  it("refuses ids outside the pool, and an unmarked target", async () => {
    const port = createFakeDrillTarget({ foreign: ["9002"] });
    const outside = { id: "100", label: "x" };
    for (const op of [
      port.start(outside),
      port.probe(outside, [{ kind: "boot" }], later()),
      port.teardown(outside),
    ]) {
      await expect(op).rejects.toSatisfy((e: unknown) => isPortError(e, "Forbidden"));
    }
    await expect(port.teardown({ id: "9002", label: "x" })).rejects.toSatisfy((e: unknown) =>
      isPortError(e, "Forbidden"),
    );
    expect(await port.listLeftovers()).toEqual([]);
  });

  it("allocates distinct pool ids and reports a full pool as Conflict", async () => {
    const port = createFakeDrillTarget({ pool: ["9900", "9901"] });
    const a = await port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "a" });
    const b = await port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "b" });
    expect(new Set([a.id, b.id]).size).toBe(2);
    await expect(
      port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "c" }),
    ).rejects.toSatisfy((e: unknown) => isPortError(e, "Conflict"));
    await port.teardown(a);
    await expect(
      port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "d" }),
    ).resolves.toBeDefined();
  });

  it("reports an unknown backup as NotFound and a foreign source kind as Invalid", async () => {
    const port = createFakeDrillTarget();
    await expect(port.prepare(backup("nope"), { planId: "x" })).rejects.toSatisfy((e: unknown) =>
      isPortError(e, "NotFound"),
    );
    await expect(
      port.prepare(
        { ...backup(FAKE_DRILL_BACKUPS.passes), kind: "archive" as never },
        { planId: "x" },
      ),
    ).rejects.toSatisfy((e: unknown) => isPortError(e, "Invalid"));
  });

  it("has a default pool of at least four ids", () => {
    expect(FAKE_DRILL_POOL.length).toBeGreaterThanOrEqual(4);
  });
});

describe("fake drill target capacity", () => {
  it("has a free id until the pool is used up, a foreign id never counts as free", async () => {
    const port = createFakeDrillTarget({ pool: ["9900", "9901"], foreign: ["9901"] });
    expect(await port.hasFreeId()).toBe(true);
    await port.prepare(backup(FAKE_DRILL_BACKUPS.passes), { planId: "p" });
    expect(await port.hasFreeId()).toBe(false);
  });
});

describe("fake drill target demo seeding", () => {
  it("restores an unknown backup by its VM's scenario, else the fallback, else NotFound", async () => {
    const port = createFakeDrillTarget({
      byVmid: { 9003: "missingFile" },
      fallback: "passes",
    });
    const a = await port.prepare({ ...backup("hv:vzdump-1"), vmid: 9003 }, { planId: "p" });
    await port.start(a);
    const res = await port.probe(
      a,
      [{ kind: "boot" }, { kind: "file", path: "/etc/app/app.conf" }],
      later(),
    );
    expect(res.map((r) => r.status)).toEqual(["passed", "failed"]);
    const b = await port.prepare({ ...backup("hv:vzdump-2"), vmid: 9001 }, { planId: "p" });
    await port.start(b);
    expect(
      (await port.probe(b, [{ kind: "file", path: "/etc/app/app.conf" }], later()))[0]?.status,
    ).toBe("passed");
    const strict = createFakeDrillTarget();
    await expect(strict.prepare(backup("hv:unknown"), { planId: "p" })).rejects.toSatisfy(
      (e: unknown) => isPortError(e, "NotFound"),
    );
  });
});

describe("fake drill target: in-guest checks (spec 067)", () => {
  const DB = {
    kind: "database",
    engine: "postgres",
    query: "select count(*) from orders",
  } as const;
  const HTTP = { kind: "http", url: "http://localhost:8080/health", bodyMatches: "ok" } as const;
  const probe = async (
    checks: Parameters<ReturnType<typeof createFakeDrillTarget>["probe"]>[1],
    opts: Parameters<typeof createFakeDrillTarget>[0] = {},
    backupId: string = FAKE_DRILL_BACKUPS.passes,
    secrets: Record<string, string> = {},
  ) => {
    const port = createFakeDrillTarget(opts);
    const t = await port.prepare(backup(backupId), { planId: "p" });
    await port.start(t);
    return port.probe(t, [{ kind: "boot" }, { kind: "agent" }, ...checks], later(), secrets);
  };

  it("reports the exec capability", () => {
    expect(createFakeDrillTarget().capabilities().exec).toBe(true);
  });

  it("the demo guest passes a database and an http check, and fails the advisory command", async () => {
    const res = await probe([
      DB,
      HTTP,
      {
        kind: "command",
        argv: ["systemctl", "is-active", "backup-agent"],
        required: false,
        retrySec: 0,
      },
    ]);
    expect(res.slice(2).map((r) => [r.status, r.detail])).toEqual([
      ["passed", "1 row, first value 1824"],
      ["passed", "status 200, body matched"],
      ["failed", "exit 3, expected 0"],
    ]);
  });

  it("a missing client fails with its name", async () => {
    const res = await probe([DB], { exec: [{ when: "psql", steps: [FAKE_EXEC_MISSING] }] });
    expect(res[2]).toMatchObject({ status: "failed", detail: "psql not found" });
  });

  it("a slow service passes on a retry, without really waiting", async () => {
    const t0 = Date.now();
    const res = await probe([{ ...HTTP, retrySec: 60 }], {
      exec: [{ when: "localhost:8080", steps: [fakeExit(7), fakeExit(7), fakeExit(0, "ok\n200")] }],
    });
    expect(res[2]?.status).toBe("passed");
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("without a guest agent every in-guest check is not-run, or failed when no agent check ran", async () => {
    const res = await probe([DB, HTTP], {}, FAKE_DRILL_BACKUPS.noAgent);
    expect(res.map((r) => r.status)).toEqual(["passed", "failed", "not-run", "not-run"]);
    const port = createFakeDrillTarget();
    const t = await port.prepare(backup(FAKE_DRILL_BACKUPS.noAgent), { planId: "p" });
    const bare = await port.probe(t, [{ ...DB, retrySec: 4 }], later());
    expect(bare[0]).toMatchObject({ status: "failed", detail: "the guest agent did not answer" });
  });

  it("hands the secret to the command's environment only", async () => {
    const seen: string[] = [];
    const res = await probe(
      [{ ...DB, secret: { env: "PG_DRILL_PASSWORD" }, retrySec: 0 }],
      {
        exec: [
          {
            when: "psql",
            steps: [
              (req) => {
                seen.push(JSON.stringify(req.env), req.argv.join(" "));
                return fakeExit(0, "7\n");
              },
            ],
          },
        ],
      },
      FAKE_DRILL_BACKUPS.passes,
      { PG_DRILL_PASSWORD: "fake-pw-value" },
    );
    expect(res[2]?.status).toBe("passed");
    expect(seen[0]).toContain("fake-pw-value");
    expect(seen[1]).not.toContain("fake-pw-value");
    expect(JSON.stringify(res)).not.toContain("fake-pw-value");
  });
});
