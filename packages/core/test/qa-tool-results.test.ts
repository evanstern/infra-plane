// T002 (spec 039): a succeeded tool step keeps its redacted structured result on the record,
// server-side only; every view, stream part and review output drops it; the step view gets a
// redacted raw result capped at 16 KB.
import { describe, expect, it } from "vitest";
import { answerView } from "../src/app/qa-review.js";
import {
  RAW_RESULT_CAP,
  rawResultOf,
  STORED_RESULT_CAP,
  stepViewOf,
  storeResult,
} from "../src/app/tool-results.js";
import { ask, readAnswer } from "./support/qa-harness.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

describe("storeResult", () => {
  it("redacts secret keys and credential-shaped strings", () => {
    const { result, cut } = storeResult({
      vm: { name: "a", password: "hunter2", note: "token=abc123 and more" },
    });
    expect(cut).toBe(false);
    expect(JSON.stringify(result)).not.toContain("hunter2");
    expect(JSON.stringify(result)).not.toContain("abc123");
  });

  it("trims the longest array to fit the 256 KB cap and says so", () => {
    const rows = Array.from({ length: 20000 }, (_, i) => ({ id: i, text: "x".repeat(40) }));
    const { result, cut } = storeResult({ vms: rows, stale: false });
    expect(cut).toBe(true);
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(STORED_RESULT_CAP);
    const kept = (result as { vms: unknown[]; stale: boolean }).vms;
    expect(kept.length).toBeGreaterThan(0);
    expect(kept[0]).toEqual(rows[0]);
  });

  it("stores null, cut, for an oversized value with nothing to trim", () => {
    expect(storeResult({ blob: "x".repeat(STORED_RESULT_CAP + 10) })).toEqual({
      result: null,
      cut: true,
    });
  });
});

describe("rawResultOf", () => {
  it("is redacted JSON, cut at 16 KB with a marker", () => {
    const raw = rawResultOf({ blob: "y".repeat(RAW_RESULT_CAP * 2), secret: "s3" });
    expect(raw.length).toBeLessThan(RAW_RESULT_CAP + 100);
    expect(raw).toContain("[cut:");
    expect(rawResultOf({ secret: "s3" })).not.toContain("s3");
  });
});

describe("a turn that calls a tool", () => {
  const run = async () => {
    const t = setupToolTurn({
      script: [callsOf({ name: "get_vm", arguments: { vmid: 101 } })],
    });
    const out = await ask(t.h, "is vm-example-01 running?");
    await out.level3;
    return { ...t, ...out };
  };

  it("stores the redacted result on the record", async () => {
    const { h, claim } = await run();
    const rec = await readAnswer(h, claim.answer.id);
    const step = rec.toolCalls?.[0];
    expect(step?.result).toMatchObject({ vm: { vmid: 101, name: "vm-example-01" } });
    expect(step?.resultCut).toBe(false);
    expect(typeof step?.asOf).toBe("string");
  });

  it("never sends the result in the stream or the answer view; the view has the raw copy", async () => {
    const { h, claim, events } = await run();
    for (const e of events) {
      if (e.type === "tool") {
        expect("result" in e.data).toBe(false);
        expect("rawResult" in e.data).toBe(false);
      }
    }
    const rec = await readAnswer(h, claim.answer.id);
    const view = answerView(rec);
    const step = view.toolCalls?.[0];
    expect(step).toBeDefined();
    expect("result" in (step ?? {})).toBe(false);
    expect("resultCut" in (step ?? {})).toBe(false);
    expect("asOf" in (step ?? {})).toBe(false);
    expect(step?.rawResult).toContain("vm-example-01");
    expect((step?.rawResult ?? "").length).toBeLessThanOrEqual(RAW_RESULT_CAP + 100);
    const stored = rec.toolCalls?.[0];
    if (!stored) throw new Error("no stored step");
    expect(stepViewOf({ ...stored, state: "failed" }).rawResult).toBeUndefined();
  });
});
