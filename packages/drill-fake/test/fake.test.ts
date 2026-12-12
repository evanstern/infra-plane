import { createHash } from "node:crypto";
import { type DrillBackup, isPortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeDrillTarget, FAKE_DRILL_BACKUPS, FAKE_DRILL_POOL } from "../src/index.js";

const later = () => new Date(Date.now() + 60_000);
const backup = (id: string): DrillBackup => ({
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
