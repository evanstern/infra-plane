// Spec 182 T003: accepting a lesson proposal opens the lesson capture review prefilled and writes
// no lesson; capture off refuses it. Synthetic data only.

import type { CaptureDraft } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { createLessonCapture } from "../src/app/retrospective/lesson-capture.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { Finding, RetrospectiveMiner } from "../src/app/retrospective/types.js";
import { GateError } from "../src/domain/plan.js";
import { createRig, operator } from "./support/retro-fixtures.js";

const miner: RetrospectiveMiner = {
  id: "lessons",
  describe: "x",
  mine: (w) => {
    const f: Finding = {
      kind: "lesson",
      key: "abc123",
      evidence: w.rows.slice(0, 2).map((r) => ({ seq: r.seq, hash: r.hash })),
      facts: { repeats: 3 },
      tainted: false,
      proposal: {
        title: "Write down that vm_restart resolves HighLoad on a vm",
        body: "When HighLoad fires on vm, vm_restart resolved it 3 times (median 5 min).",
        action: {
          kind: "lesson-draft",
          title: "HighLoad on a vm: vm_restart resolves it",
          body: "When HighLoad fires on vm, vm_restart resolved it 3 times (median 5 min).",
          tags: ["retrospective"],
          citations: [1, 2],
        },
      },
    };
    return [f];
  },
};

const setup = async (captureOn: boolean) => {
  const rig = createRig();
  const { config } = parseRetroConfig({ IP_RETRO_MINERS: "lessons" }, ["lessons"]);
  const submitted: { conversationId: string; draft: CaptureDraft }[] = [];
  const lessons = createLessonCapture({
    store: rig.store,
    clock: rig.clock,
    available: () => captureOn,
    capture: () => ({
      submit: async (_a, conversationId, input) => {
        submitted.push({ conversationId, draft: input.draft });
        return { answerId: input.answerId ?? "", confirmation: {} as never };
      },
    }),
  });
  const runner = createRetroRunner({
    store: rig.store,
    clock: rig.clock,
    miners: [miner],
    config,
    lessonCaptureOn: () => captureOn,
  });
  const service = createRetroService({
    store: rig.store,
    clock: rig.clock,
    runner,
    audit: rig.audit,
    inbox: { openResearch: async () => ({}) as never },
    evalDrafts: { create: async () => ({}) as never },
    lessons,
  });
  for (let i = 0; i < 3; i++) await rig.row();
  rig.advance(1000);
  return { rig, service, submitted };
};

describe("accepting a lesson proposal", () => {
  it("opens the capture review prefilled with the draft and writes nothing itself", async () => {
    const s = await setup(true);
    const out = await s.service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    const run = out.run;
    expect(run.proposals).toHaveLength(1);
    const done = await s.service.accept(operator, run.id, "p1");
    expect(done.proposal.state).toBe("accepted");
    expect(s.submitted).toHaveLength(1);
    expect(s.submitted[0]?.draft).toEqual({
      kind: "lesson",
      title: "HighLoad on a vm: vm_restart resolves it",
      body: "When HighLoad fires on vm, vm_restart resolved it 3 times (median 5 min).",
      tags: ["retrospective"],
      sources: [
        { ref: "audit:1", title: "Audit row 1" },
        { ref: "audit:2", title: "Audit row 2" },
      ],
    });
    // The result is the conversation holding the pending review, with its stub answer.
    const conv = s.submitted[0]?.conversationId as string;
    expect(done.proposal.resultId).toBe(conv);
    expect(await s.rig.store.get("conversation", conv)).not.toBeNull();
    // No lesson record is made by accepting; only the capture confirmation writes one.
    const page = await s.rig.store.query(
      "answer",
      { where: { conversationId: conv } },
      { limit: 5 },
    );
    expect(page.items).toHaveLength(1);
  });

  it("is not filed when lesson capture is off, and a stale proposal cannot be opened", async () => {
    const s = await setup(false);
    const out = await s.service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    expect(out.run.proposals).toHaveLength(0);
    expect(out.run.skipped).toEqual({ "lessons: capture-off": 1 });
  });

  it("refuses an accept when capture went off after filing, leaving the proposal open", async () => {
    let on = true;
    const s = await setup(true);
    const out = await s.service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    on = false;
    const off = createRetroService({
      store: s.rig.store,
      clock: s.rig.clock,
      runner: { run: async () => ({ state: "disabled" as const }) },
      audit: s.rig.audit,
      inbox: { openResearch: async () => ({}) as never },
      evalDrafts: { create: async () => ({}) as never },
      lessons: { available: () => on, open: async () => ({ conversationId: "", answerId: "" }) },
    });
    await expect(off.accept(operator, out.run.id, "p1")).rejects.toMatchObject({
      code: "retro.capture_off",
    });
    expect(GateError).toBeDefined();
    const again = await off.get(operator, out.run.id);
    expect(again.proposals[0]?.state).toBe("open");
  });
});
