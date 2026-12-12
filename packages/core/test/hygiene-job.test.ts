// Spec 048 T003: the hygiene.collect job (record). Collects every target, at most four at once,
// each with a deadline; a failing target is recorded with its word and the run succeeds; the run
// fails only when every target fails; one host-facts record per target per run; retention keeps the
// latest 30 per target; targets not in the inventory are ignored and named in the summary.
import { describe, expect, it } from "vitest";
import {
  createHostFactsStore,
  createHygieneCollectJob,
  HYGIENE_COLLECT_JOB_ID,
} from "../src/app/hygiene/index.js";
import { createJobRegistry, JOB_KINDS, type JobContext } from "../src/app/scheduler/jobs.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubHosts, factsOf, stubInventory } from "./support/stub-hosts.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");

const ctxOf = (deadlineMs = 600_000): JobContext => ({
  now: NOW,
  deadline: new Date(NOW.getTime() + deadlineMs),
  signal: new AbortController().signal,
  clock: () => NOW,
  sources: [],
});

const setup = (
  entities: string[],
  opts: { delayMs?: number; vmids?: number[]; targetDeadlineMs?: number } = {},
) => {
  const store = createMiniStore();
  const port = createStubHosts(entities, () => NOW, opts.delayMs ?? 0);
  const job = createHygieneCollectJob({
    port,
    store,
    inventory: stubInventory(opts.vmids),
    clock: () => NOW,
    ...(opts.targetDeadlineMs !== undefined ? { targetDeadlineMs: opts.targetDeadlineMs } : {}),
  });
  return { store, port, job, records: createHostFactsStore(store) };
};

describe("hygiene.collect job kind", () => {
  it("is a record job and registers into the job registry", () => {
    const { job } = setup([]);
    expect(job.id).toBe(HYGIENE_COLLECT_JOB_ID);
    expect(job.id).toBe("hygiene.collect");
    expect(job.effect).toBe("record");
    const reg = createJobRegistry({ kinds: [...JOB_KINDS, job], sources: [] });
    expect(reg.get("hygiene.collect")?.title).toBe("Collect host hygiene");
    expect(JOB_KINDS.map((k) => k.id)).not.toContain("hygiene.collect");
  });

  it("collects every target and records one host-facts record per target", async () => {
    const { job, records, port } = setup(["vm:9001", "vm:9002", "vm:9003"]);
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(r.summary).toContain("3 of 3 hosts collected");
    expect(port.collected.sort()).toEqual(["vm:9001", "vm:9002", "vm:9003"]);
    for (const e of ["vm:9001", "vm:9002", "vm:9003"]) {
      const recs = await records.recent(e);
      expect(recs).toHaveLength(1);
      expect(recs[0]?.error).toBeNull();
      expect(recs[0]?.facts?.entity).toBe(e);
    }
    expect(r.rows).toHaveLength(3);
  });

  it("collects at most four targets in parallel", async () => {
    const entities = Array.from({ length: 10 }, (_, i) => `vm:${9001 + i}`);
    const { job, port } = setup(entities, {
      delayMs: 15,
      vmids: [9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008, 9009, 9010],
    });
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(port.collected).toHaveLength(10);
    expect(port.peak()).toBe(4);
  });

  it("gives each target a deadline no later than the run's own", async () => {
    const { job, port } = setup(["vm:9001"]);
    await job.run(ctxOf(30_000), {});
    const d = port.deadlines.get("vm:9001");
    expect(d?.getTime()).toBe(NOW.getTime() + 30_000);
    const wide = setup(["vm:9001"]);
    await wide.job.run(ctxOf(3_600_000), {});
    expect(wide.port.deadlines.get("vm:9001")?.getTime()).toBeLessThan(NOW.getTime() + 3_600_000);
  });

  it("records a target that does not answer in time as timeout, and goes on", async () => {
    const { job, port, records } = setup(["vm:9001", "vm:9002"], { targetDeadlineMs: 40 });
    port.script.set("vm:9001", "hang");
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(r.summary).toContain("vm:9001 (timeout)");
    expect((await records.recent("vm:9001"))[0]?.error).toBe("timeout");
    expect((await records.recent("vm:9002"))[0]?.error).toBeNull();
  });

  it("records a failing target with its error word, and the run still succeeds", async () => {
    const { job, port, records } = setup(["vm:9001", "vm:9002", "vm:9004"]);
    port.script.set("vm:9004", "unreachable");
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(r.summary).toContain("2 of 3 hosts collected");
    expect(r.summary).toContain("vm:9004 (unreachable)");
    const failed = (await records.recent("vm:9004"))[0];
    expect(failed?.error).toBe("unreachable");
    expect(failed?.facts).toBeNull();
    expect(r.rows?.find((x) => x.entity === "vm:9004")).toMatchObject({ result: "unreachable" });
  });

  it("maps each of the five words through", async () => {
    const words = [
      "unreachable",
      "unauthorized",
      "host-key-mismatch",
      "timeout",
      "unsupported",
    ] as const;
    const entities = ["vm:9001", "vm:9002", "vm:9003", "vm:9004", "node:pve-example"];
    const { job, port, records } = setup(entities);
    for (const [i, e] of entities.entries()) port.script.set(e, words[i] as (typeof words)[number]);
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("failed");
    for (const [i, e] of entities.entries()) {
      expect((await records.recent(e))[0]?.error).toBe(words[i]);
    }
  });

  it("fails the run only when every target fails", async () => {
    const { job, port } = setup(["vm:9001", "vm:9002"]);
    port.script.set("vm:9001", "unauthorized");
    port.script.set("vm:9002", "host-key-mismatch");
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("failed");
    expect(r.summary).toContain("0 of 2 hosts collected");
    expect(r.summary).toContain("vm:9002 (host-key-mismatch)");
  });

  it("writes one record per target per run, and keeps the latest 30 per target", async () => {
    const { job, port, records, store } = setup(["vm:9001", "vm:9002"]);
    for (let run = 1; run <= 35; run++) {
      port.script.set(
        "vm:9001",
        factsOf("vm:9001", NOW, {
          updates: { pending: run, security: 0, items: [], truncated: false },
        }),
      );
      await job.run(ctxOf(), {});
    }
    const kept = await records.recent("vm:9001");
    expect(kept).toHaveLength(30);
    expect(kept.map((r) => r.facts?.updates?.pending)).toEqual(
      Array.from({ length: 30 }, (_, i) => 35 - i),
    );
    // The store holds exactly the kept records: nothing grows without bound.
    const all = await store.query("host-facts", { where: { entity: "vm:9001" } }, { limit: 100 });
    expect(all.items).toHaveLength(30);
    expect(await records.recent("vm:9002")).toHaveLength(30);
  });

  it("ignores a target whose entity is not in the inventory and names it in the summary", async () => {
    const { job, port, records } = setup(["vm:9001", "vm:9999", "node:nowhere"]);
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(port.collected).toEqual(["vm:9001"]);
    expect(r.summary).toContain("1 of 1 hosts collected");
    expect(r.summary).toContain("vm:9999");
    expect(r.summary).toContain("node:nowhere");
    expect(await records.recent("vm:9999")).toHaveLength(0);
  });

  it("collects a node target that is in the inventory", async () => {
    const { job, port } = setup(["node:pve-example"]);
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(port.collected).toEqual(["node:pve-example"]);
  });

  it("succeeds with nothing to collect when no target is in the inventory", async () => {
    const { job } = setup(["vm:9999"]);
    const r = await job.run(ctxOf(), {});
    expect(r.outcome).toBe("succeeded");
    expect(r.summary).toContain("no hosts to collect");
    expect(r.summary).toContain("vm:9999");
  });

  it("accepts no input", () => {
    const { job } = setup([]);
    expect(job.input.safeParse({}).success).toBe(true);
    expect(job.input.safeParse({ extra: 1 }).success).toBe(false);
  });
});
