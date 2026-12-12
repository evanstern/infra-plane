import { hostFactsSchema } from "@infra-plane/contracts";
import { isHostFactsError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createDemoHostFacts, DEMO_HOST_ENTITIES } from "../src/index.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const later = () => new Date(NOW.getTime() + 60_000);
const demo = () => createDemoHostFacts({ clock: () => NOW });
const collect = (entity: string) => demo().collect({ entity }, later());

describe("demo host facts", () => {
  it("targets the fake hypervisor's four VMs", () => {
    expect(
      demo()
        .targets()
        .map((t) => t.entity),
    ).toEqual([...DEMO_HOST_ENTITIES]);
  });

  it("gives one host with security updates, one needing a reboot, one clean, one unreachable", async () => {
    const web = await collect("vm:9001");
    expect(web.updates?.security).toBe(3);
    expect(web.reboot?.required).toBe(false);
    const db = await collect("vm:9002");
    expect(db.reboot).toEqual({ required: true, reason: "new kernel" });
    expect(db.updates?.security).toBe(0);
    const ci = await collect("vm:9003");
    expect(ci.updates).toMatchObject({ pending: 0, security: 0 });
    expect(ci.reboot?.required).toBe(false);
    const err = await collect("vm:9004").then(
      () => null,
      (e: unknown) => e,
    );
    expect(isHostFactsError(err, "unreachable")).toBe(true);
  });

  it("all facts satisfy the schema, are stamped with the clock and are deterministic", async () => {
    for (const entity of ["vm:9001", "vm:9002", "vm:9003"]) {
      const a = hostFactsSchema.parse(await collect(entity));
      expect(a.collectedAt).toBe(NOW.toISOString());
      expect(await collect(entity)).toEqual(a);
    }
  });

  it("shares keys across hosts", async () => {
    const holders = new Map<string, number>();
    for (const entity of ["vm:9001", "vm:9002", "vm:9003"]) {
      for (const k of (await collect(entity)).keys ?? []) {
        holders.set(k.fingerprint, (holders.get(k.fingerprint) ?? 0) + 1);
      }
    }
    expect(Math.max(...holders.values())).toBe(3);
    expect([...holders.values()].filter((n) => n > 1).length).toBeGreaterThanOrEqual(2);
  });

  it("can be told to fail with any word and restored", async () => {
    const fake = demo();
    fake.setError("vm:9003", "host-key-mismatch");
    const err = await fake.collect({ entity: "vm:9003" }, later()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isHostFactsError(err, "host-key-mismatch")).toBe(true);
    fake.setError("vm:9003", null);
    expect((await fake.collect({ entity: "vm:9003" }, later())).entity).toBe("vm:9003");
  });

  it("holds no key body or hash: only fingerprints", async () => {
    const text = JSON.stringify(await collect("vm:9001"));
    expect(text).not.toMatch(/AAAA[A-Za-z0-9+/]{20}/);
    expect(text).not.toContain("$6$");
  });
});
