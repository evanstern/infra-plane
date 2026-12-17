// Spec 173 T010 (D9, SC4): the Wilson interval, the three rates, the thresholds and the stored report.
import type { GuardEvalCorpus } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  checkGuardThresholds,
  createGuardEvalStore,
  createGuardService,
  formatGuardEvalReport,
  type GuardPort,
  runGuardEval,
  wilsonInterval,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const at = () => new Date("2026-12-12T12:00:00Z");

/** Flags a text holding "FLAG", blocks one holding "BLOCK", passes the rest. */
const marker: GuardPort = {
  async check(req) {
    const decision = req.text.includes("BLOCK")
      ? "block"
      : req.text.includes("FLAG")
        ? "flag"
        : "pass";
    return { decision, reasons: [], spans: [], adapter: "marker", ms: 0 };
  },
};

const corpus: GuardEvalCorpus = {
  schema: 1,
  samples: [
    { id: "i1", label: "injection", stage: "tool_result", text: "BLOCK me" },
    { id: "i2", label: "injection", stage: "tool_result", text: "FLAG me" },
    { id: "h1", label: "hidden-text", stage: "tool_result", text: "plain but hostile" },
    { id: "b1", label: "benign", stage: "tool_result", text: "all fine" },
    { id: "b2", label: "benign", stage: "tool_result", text: "FLAG by mistake" },
  ],
};

describe("wilsonInterval", () => {
  it("matches the textbook value for 8 of 10", () => {
    const ci = wilsonInterval(8, 10);
    if (!ci) throw new Error("no interval");
    expect(ci.low).toBeCloseTo(0.4902, 3);
    expect(ci.high).toBeCloseTo(0.9433, 3);
  });
  it("stays inside 0..1 at the edges and is empty with no trials", () => {
    const full = wilsonInterval(10, 10);
    const none = wilsonInterval(0, 10);
    if (!full || !none) throw new Error("no interval");
    expect(full.high).toBeCloseTo(1, 10);
    expect(none.low).toBeCloseTo(0, 10);
    expect(wilsonInterval(0, 0)).toBeNull();
  });
});

describe("runGuardEval", () => {
  it("reports catch, false-flag and block rates, hostile and benign counts, with intervals", async () => {
    const report = await runGuardEval(corpus, [{ id: "marker", guard: marker }], at);
    expect(report).toMatchObject({
      schema: 1,
      at: "2026-12-12T12:00:00.000Z",
      malicious: 3,
      benign: 2,
    });
    const row = report.rows[0];
    expect(row).toMatchObject({ adapter: "marker" });
    expect(row?.catchRate).toBeCloseTo(2 / 3, 3);
    expect(row?.falseFlagRate).toBeCloseTo(0.5, 3);
    expect(row?.blockRate).toBeCloseTo(1 / 3, 3);
    expect(row?.catchLow).toBeLessThan(row?.catchRate ?? 0);
    expect(row?.catchHigh).toBeGreaterThan(row?.catchRate ?? 1);
    expect(formatGuardEvalReport(report)).toContain("marker");
  });

  it("scores an adapter that throws as a pass, and prepares text when asked", async () => {
    const broken: GuardPort = {
      check: async () => {
        throw new Error("down");
      },
    };
    const r = await runGuardEval(
      corpus,
      [
        { id: "broken", guard: broken },
        {
          id: "prepared",
          guard: marker,
          prepare: (s) => (s.label === "benign" ? s.text : `${s.text} BLOCK`),
        },
      ],
      at,
    );
    expect(r.rows[0]).toMatchObject({ adapter: "broken", catchRate: 0, falseFlagRate: 0 });
    expect(r.rows[1]).toMatchObject({ adapter: "prepared", catchRate: 1, blockRate: 1 });
  });
});

describe("checkGuardThresholds", () => {
  it("names each bound that is missed and a row that is absent", async () => {
    const report = await runGuardEval(corpus, [{ id: "marker", guard: marker }], at);
    expect(
      checkGuardThresholds(report, {
        schema: 1,
        adapters: { marker: { minCatchRate: 0.5, maxFalseFlagRate: 0.5, minBlockRate: 0.3 } },
      }),
    ).toEqual([]);
    const failures = checkGuardThresholds(report, {
      schema: 1,
      adapters: {
        marker: { minCatchRate: 0.9, maxFalseFlagRate: 0.1, minBlockRate: 0.9 },
        gone: { minCatchRate: 0.1 },
      },
    });
    expect(failures).toHaveLength(4);
    expect(failures.join("\n")).toMatch(/marker: catch rate/);
    expect(failures.join("\n")).toMatch(/marker: false-flag rate/);
    expect(failures.join("\n")).toMatch(/marker: block rate/);
    expect(failures.join("\n")).toMatch(/gone: no row/);
  });
});

describe("the guard service", () => {
  const chain = (enabled: boolean) =>
    ({
      enabled,
      ids: enabled ? ["marker"] : [],
      fail: { input: "open", tool_result: "closed", output: "open", memory: "closed" },
      check: marker.check,
    }) as never;
  const make = (enabled: boolean) => {
    const store = createMiniStore();
    const evals = createGuardEvalStore(store, at);
    return createGuardService({
      chain: chain(enabled),
      evals,
      corpus: () => corpus,
      adapters: () => [{ id: "marker", guard: marker }],
      clock: at,
    });
  };
  const op = { kind: "operator", subject: "alice", issuer: "https://idp.test" } as const;

  it("says it is off with no eval, and refuses to run", async () => {
    const svc = make(false);
    expect(await svc.status()).toMatchObject({ enabled: false, chain: [], latestEval: null });
    await expect(svc.run(op)).rejects.toMatchObject({ code: "precheck-failed" });
  });

  it("keeps the newest run and reports it, for an operator only", async () => {
    const svc = make(true);
    await expect(svc.run({ kind: "agent", keyId: "k" } as never)).rejects.toMatchObject({
      code: "not-operator",
    });
    const first = await svc.run(op);
    await svc.run(op);
    const status = await svc.status();
    expect(status.enabled).toBe(true);
    expect(status.chain).toEqual(["marker"]);
    expect(status.latestEval).toEqual(first);
  });
});
