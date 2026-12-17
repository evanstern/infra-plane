// Spec 177 T002: the runner. Window by seq with chain verification, de-dup by key with the 90 day
// rule, the proposal cap, and nothing at all with no miner enabled. Synthetic rows only.
import { describe, expect, it } from "vitest";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import type { RetroRunRecord } from "../src/app/retrospective/record.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import type { Finding, RetrospectiveMiner } from "../src/app/retrospective/types.js";
import { createRig, operator } from "./support/retro-fixtures.js";

const DAY = 86_400_000;

/** One finding per `vm_status` row on vm 900, keyed by the row's seq mod `groups`. */
const fakeMiner = (groups = 100): RetrospectiveMiner => ({
  id: "fake",
  describe: "finds vm_status rows",
  mine: (w) => {
    const by = new Map<string, Finding>();
    for (const r of w.rows) {
      if (r.tool !== "vm_status") continue;
      const key = `g${r.seq % groups}`;
      const prev = by.get(key);
      const evidence = [...(prev?.evidence ?? []), { seq: r.seq, hash: r.hash }];
      by.set(key, {
        kind: "fake",
        key,
        evidence,
        facts: { group: key, rows: evidence.length },
        tainted: false,
        proposal: {
          title: `Look at ${key}`,
          body: `Seen ${evidence.length} times on vm 900.`,
          action: {
            kind: "research-item",
            conversationId: "c1",
            question: "q",
            questions: ["q"],
            sourcesSearched: ["docs"],
            abstainReason: "no-sources",
          },
        },
      });
    }
    return [...by.values()];
  },
});

const setup = (env: Record<string, string> = { IP_RETRO_MINERS: "fake" }) => {
  const rig = createRig();
  const { config } = parseRetroConfig(env, ["fake"]);
  const runner = createRetroRunner({
    store: rig.store,
    clock: rig.clock,
    miners: [fakeMiner(env.GROUPS ? Number(env.GROUPS) : 100)],
    config,
  });
  return { rig, runner };
};

const complete = (
  o: Awaited<ReturnType<ReturnType<typeof setup>["runner"]["run"]>>,
): RetroRunRecord => {
  if (o.state !== "complete") throw new Error(`run was ${o.state}`);
  return o.run;
};

describe("retro runner", () => {
  it("does nothing with no miner enabled: no read, no record", async () => {
    const { rig, runner } = setup({});
    await rig.row();
    expect((await runner.run(operator, "manual")).state).toBe("disabled");
    expect(await runner.runs()).toEqual([]);
  });

  it("cites rows by seq and hash and reads only new rows on the next run", async () => {
    const { rig, runner } = setup({ IP_RETRO_MINERS: "fake", GROUPS: "1" });
    const a = await rig.row();
    const b = await rig.row();
    rig.advance(1000);
    const first = complete(await runner.run(operator, "manual"));
    expect(first.rowsRead).toBe(2);
    expect(first.fromSeq).toBe(0);
    expect(first.toSeq).toBe(1);
    expect(first.proposals).toHaveLength(1);
    expect(first.proposals[0]?.evidence).toEqual([
      { seq: a.seq, hash: a.hash },
      { seq: b.seq, hash: b.hash },
    ]);
    expect(first.proposals[0]?.state).toBe("open");

    const c = await rig.row();
    rig.advance(1000);
    const second = complete(await runner.run(operator, "schedule"));
    expect(second.fromSeq).toBe(c.seq);
    expect(second.rowsRead).toBe(1);
  });

  it("does not read rows older than the window", async () => {
    const { rig, runner } = setup();
    await rig.row();
    rig.advance(8 * DAY);
    const run = complete(await runner.run(operator, "manual"));
    expect(run.rowsRead).toBe(0);
    expect(run.proposals).toEqual([]);
  });

  it("stops the run when a row was tampered with, and proposes nothing", async () => {
    const { rig, runner } = setup();
    await rig.row();
    const bad = await rig.row({ tool: "vm_status" });
    await rig.row();
    rig.store.seed("audit", { ...bad, args: { altered: true } });
    rig.advance(1000);
    const out = await runner.run(operator, "manual");
    expect(out.state).toBe("stopped");
    if (out.state !== "stopped") return;
    expect(out.run.proposals).toEqual([]);
    expect(out.run.reason).toContain(`seq ${bad.seq}`);
  });

  it("stops when a verified row changed since the last run", async () => {
    const { rig, runner } = setup();
    const a = await rig.row();
    rig.advance(1000);
    complete(await runner.run(operator, "manual"));
    await rig.row();
    rig.store.seed("audit", { ...a, args: { altered: true } });
    rig.advance(1000);
    expect((await runner.run(operator, "manual")).state).toBe("stopped");
  });

  it("stops when a row is missing from the chain", async () => {
    const { rig, runner } = setup();
    await rig.row();
    await rig.row();
    const gone = await rig.row();
    await rig.row();
    rig.store.seed("audit", { ...gone, createdAt: new Date(0), at: new Date(0) });
    rig.advance(1000);
    const out = await runner.run(operator, "manual");
    expect(out.state).toBe("stopped");
  });

  it("does not propose a key still open from an earlier run", async () => {
    const { rig, runner } = setup({ IP_RETRO_MINERS: "fake", GROUPS: "1" });
    await rig.row();
    rig.advance(1000);
    complete(await runner.run(operator, "manual"));
    await rig.row();
    rig.advance(1000);
    const second = complete(await runner.run(operator, "manual"));
    expect(second.proposals).toEqual([]);
    expect(second.deduped).toBe(1);
  });

  const decide = async (
    rig: ReturnType<typeof setup>["rig"],
    run: RetroRunRecord,
    state: "dismissed" | "accepted",
    at: Date,
  ) => {
    await rig.store.compareAndSet("retro-run", run.id, run.version, {
      ...run,
      version: run.version + 1,
      proposals: run.proposals.map((p) => ({
        ...p,
        state,
        decidedAt: at.toISOString(),
        decidedBy: "operator:x",
        evidenceAtDecision: p.evidence.length,
      })),
    });
  };

  it("keeps a dismissed key quiet inside the 90 days", async () => {
    const { rig, runner } = setup({ IP_RETRO_MINERS: "fake", GROUPS: "1" });
    await rig.row();
    rig.advance(1000);
    const first = complete(await runner.run(operator, "manual"));
    await decide(rig, first, "dismissed", rig.now);

    await rig.row();
    rig.advance(1000);
    expect(complete(await runner.run(operator, "manual")).proposals).toEqual([]);
  });

  it("proposes a decided key again when its evidence doubles, or after 90 days", async () => {
    const { rig, runner } = setup({ IP_RETRO_MINERS: "fake", GROUPS: "1" });
    await rig.row();
    rig.advance(1000);
    const first = complete(await runner.run(operator, "manual"));
    await decide(rig, first, "accepted", rig.now);

    await rig.row();
    await rig.row();
    rig.advance(1000);
    const doubled = complete(await runner.run(operator, "manual"));
    expect(doubled.proposals).toHaveLength(1);

    await decide(rig, doubled, "dismissed", rig.now);
    rig.advance(91 * DAY);
    await rig.row();
    rig.advance(1000);
    const later = complete(await runner.run(operator, "manual"));
    expect(later.proposals).toHaveLength(1);
  });

  it("files at most IP_RETRO_MAX_PROPOSALS, the best supported first", async () => {
    const { rig, runner } = setup({ IP_RETRO_MINERS: "fake", IP_RETRO_MAX_PROPOSALS: "2" });
    for (let i = 0; i < 5; i++) await rig.row();
    rig.advance(1000);
    const run = complete(await runner.run(operator, "manual"));
    expect(run.found).toBe(5);
    expect(run.proposals).toHaveLength(2);
    expect(run.capped).toBe(3);
  });

  it("refuses a second run while one is going", async () => {
    const { rig, runner } = setup();
    await rig.row();
    rig.advance(1000);
    const [a, b] = await Promise.all([
      runner.run(operator, "manual"),
      runner.run(operator, "manual"),
    ]);
    expect([a.state, b.state].sort()).toEqual(["busy", "complete"]);
  });
});

describe("retrospective.weekly job", () => {
  it("runs the runner and summarizes it", async () => {
    const { createRetrospectiveJob } = await import("../src/app/retrospective/job.js");
    const { rig, runner } = setup();
    await rig.row();
    rig.advance(1000);
    const job = createRetrospectiveJob(runner);
    expect(job.effect).toBe("record");
    const res = await job.run(
      {
        now: rig.now,
        deadline: rig.now,
        signal: new AbortController().signal,
        clock: rig.clock,
        sources: [],
      },
      {},
    );
    expect(res.outcome).toBe("succeeded");
    expect(res.summary).toContain("1 proposals");
  });

  it("says nothing runs when no miner is enabled", async () => {
    const { createRetrospectiveJob } = await import("../src/app/retrospective/job.js");
    const { runner } = setup({});
    const res = await createRetrospectiveJob(runner).run(
      {
        now: new Date(),
        deadline: new Date(),
        signal: new AbortController().signal,
        clock: () => new Date(),
        sources: [],
      },
      {},
    );
    expect(res.summary).toContain("no retrospective miner");
  });
});
