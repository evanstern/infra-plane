// Which metrics-history instance serves a subject, and the hourly cache (spec 130 R3, SC2).
import { describe, expect, it } from "vitest";
import { createHistoryRouter } from "../src/app/history/router.js";
import { PortError } from "../src/ports/errors.js";
import type { HistorySignal, MetricsHistoryPort } from "../src/ports/metrics-history.js";

const T0 = Date.parse("2026-12-11T10:15:00.000Z");
const HOUR = 3_600_000;

const instance = (
  name: string,
  kind: string,
  covered: (key: string, signal: HistorySignal) => boolean,
): MetricsHistoryPort & { reads: number; failWith: PortError | null } => {
  const i = {
    name,
    kind,
    reads: 0,
    failWith: null as PortError | null,
    covers: covered,
    series: async () => {
      i.reads++;
      if (i.failWith) throw i.failWith;
      return [{ hour: new Date(Math.floor(T0 / HOUR) * HOUR - HOUR), value: 1 }];
    },
  };
  return i;
};

const from = new Date(T0 - 28 * 24 * HOUR);
const to = new Date(Math.floor(T0 / HOUR) * HOUR);

describe("history router", () => {
  const all = () => [
    instance("rollup-example", "rollup", () => true),
    instance("fake-example", "fake", (k) => k === "vm:9002"),
    instance("beszel-example", "beszel", (k) => k.startsWith("host:")),
    instance("pve-example", "hypervisor", (k) => k.startsWith("vm:") || k.startsWith("node:")),
  ];

  it("picks hypervisor, then beszel, then fake, then rollup, whatever the configured order", () => {
    const router = createHistoryRouter({ instances: all(), clock: () => new Date(T0) });
    expect(router.choose("vm:9002", "cpu")?.name).toBe("pve-example");
    expect(router.choose("host:node-a", "cpu")?.name).toBe("beszel-example");
    expect(router.choose("workload:h/x", "cpu")?.name).toBe("rollup-example");
    const noPve = createHistoryRouter({ instances: all().slice(0, 3), clock: () => new Date(T0) });
    expect(noPve.choose("vm:9002", "cpu")?.name).toBe("fake-example");
    expect(noPve.choose("vm:9100", "cpu")?.name).toBe("rollup-example");
  });

  it("reads a window once an hour and again in the next hour", async () => {
    const pve = instance("pve-example", "hypervisor", () => true);
    let t = T0;
    const router = createHistoryRouter({ instances: [pve], clock: () => new Date(t) });
    await router.read("vm:1", "cpu", from, to);
    t += 20 * 60_000;
    await router.read("vm:1", "cpu", from, to);
    expect(pve.reads).toBe(1);
    t += HOUR;
    const next = new Date(to.getTime() + HOUR);
    await router.read("vm:1", "cpu", new Date(from.getTime() + HOUR), next);
    expect(pve.reads).toBe(2);
    router.invalidate();
    await router.read("vm:1", "cpu", new Date(from.getTime() + HOUR), next);
    expect(pve.reads).toBe(3);
  });

  it("returns a failure with the source and a reason, without a secret, and retries after five minutes", async () => {
    const pve = instance("pve-example", "hypervisor", () => true);
    pve.failWith = new PortError("Unreachable", "connection failed token=abc123");
    let t = T0;
    const router = createHistoryRouter({ instances: [pve], clock: () => new Date(t) });
    const r = await router.read("vm:1", "cpu", from, to);
    expect(r).toMatchObject({ ok: false, source: "pve-example" });
    expect(JSON.stringify(r)).not.toContain("abc123");
    await router.read("vm:1", "cpu", from, to);
    expect(pve.reads).toBe(1);
    t += 6 * 60_000;
    pve.failWith = null;
    expect((await router.read("vm:1", "cpu", from, to)).ok).toBe(true);
    expect(pve.reads).toBe(2);
  });

  it("says no source covers a subject when none does", async () => {
    const router = createHistoryRouter({
      instances: [instance("pve-example", "hypervisor", () => false)],
      clock: () => new Date(T0),
    });
    expect(await router.read("vm:1", "cpu", from, to)).toMatchObject({ ok: false, source: null });
  });
});
