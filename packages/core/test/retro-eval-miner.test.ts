// Spec 177 T006: the eval-case miner. Failed answers and rejected tool turns become findings;
// accepting one makes an eval-case-draft that validates (answer cases) through the same path as
// "Make eval case". Synthetic data only (demo-web, vm 900).

import { evalDraftIssues } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createEvalDraftService } from "../src/app/evals/draft.js";
import { createInboxService } from "../src/app/inbox/service.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { evalCaseMiner } from "../src/app/retrospective/miners/eval-cases.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { MinerContext } from "../src/app/retrospective/types.js";
import { readAuditWindow } from "../src/app/retrospective/window.js";
import type { SentenceEntry } from "../src/domain/answer.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { ago, backupState, HOUR } from "./support/inbox-fixtures.js";
import { makeAnswer, seedTurn } from "./support/retro-answers.js";
import { createRig, operator } from "./support/retro-fixtures.js";

const PLAN = "urn:infra-plane:plan:01900000-0000-7000-8000-0000000000b1";

const handle = (h: string) => ({
  handle: h,
  source: "docs",
  itemId: "runbook",
  ref: { locator: "runbook", version: "v1", url: null },
  updatedAt: "2026-01-01T00:00:00.000Z",
  kind: "document" as const,
  title: "runbook",
  chunkText: "chunk",
  carried: false,
});

const unsupportedSentence: SentenceEntry = {
  index: 0,
  text: "See the runbook [S1].",
  uncited: false,
  droppedMarkers: 0,
  heading: false,
  provenance: null,
  citations: [
    { handle: "S1", level1: "pass", level2: "n/a", level3: "unsupported", level3Reason: null },
  ],
};

const plan = (status: PlanRecord["status"]): PlanRecord =>
  ({
    id: PLAN,
    version: 3,
    createdAt: new Date("2026-12-14T05:00:00.000Z"),
    action: "vm.reboot",
    target: { adapter: "fake", node: "n1", vmid: 900, name: "demo-web" },
    vmid: 900,
    params: {},
    requestedBy: { kind: "agent", keyId: "k1" },
    steps: [],
    destructive: false,
    expectedResult: "",
    status,
    expiresAt: "2026-12-14T06:00:00.000Z",
    updatedAt: "2026-12-14T05:00:00.000Z",
    approvalId: null,
    outcome: null,
    outcomeMessage: null,
  }) as unknown as PlanRecord;

const ctxOf = (
  rig: ReturnType<typeof createRig>,
  over: Partial<MinerContext> = {},
): MinerContext => ({
  now: rig.now,
  records: { get: (t, id) => rig.store.get(t, id) },
  gapMinQuestions: 3,
  ...over,
});

const windowOf = async (rig: ReturnType<typeof createRig>) => {
  const r = await readAuditWindow(rig.store, { anchor: null, now: rig.now, windowDays: 7 });
  if (!r.ok || !r.window) throw new Error("no window");
  return r.window;
};

describe("eval-case miner", () => {
  it("proposes from an abstain that had sources and from an unsupported citation, not from no-hits", async () => {
    const rig = createRig();
    const abstained = await seedTurn(
      rig,
      makeAnswer({ abstainReason: "no-support", handles: [handle("S1")] }),
    );
    const bad = await seedTurn(
      rig,
      makeAnswer({
        question: "Where is the demo-web runbook?",
        state: "answered",
        abstainReason: null,
        handles: [handle("S1")],
        sentences: [unsupportedSentence],
      }),
    );
    await seedTurn(rig, makeAnswer({ question: "Nothing found here?", abstainReason: "no-hits" }));
    rig.advance(1000);
    const found = await evalCaseMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found.map((f) => f.facts.failure).sort()).toEqual([
      "abstained-with-sources",
      "unsupported-citations",
    ]);
    const a = found.find((f) => f.facts.failure === "abstained-with-sources");
    expect(a?.evidence).toEqual([{ seq: abstained.seq, hash: abstained.hash }]);
    expect(a?.proposal.action).toEqual({
      kind: "eval-case-draft",
      request: { from: "answer", answerId: abstained.turnId },
    });
    const u = found.find((f) => f.facts.failure === "unsupported-citations");
    expect(u?.evidence).toEqual([{ seq: bad.seq, hash: bad.hash }]);
    // The question text stays in the stored record, not in the facts.
    expect(JSON.stringify(found.map((f) => f.facts))).not.toContain("runbook?");
  });

  it("proposes from a rejected plan and from a refused call, but not from an approved plan", async () => {
    const rig = createRig();
    const turn = makeAnswer({ state: "answered", abstainReason: null });
    rig.store.seed("answer", turn);
    rig.store.seed("plan", plan("rejected"));
    const proposed = await rig.row({
      via: "assistant",
      conversationId: turn.conversationId,
      turnId: turn.id,
      tool: "plan_change",
      planId: PLAN,
      args: { action: "vm.reboot", vmid: 900 },
    });
    const refused = await rig.row({
      via: "assistant",
      conversationId: turn.conversationId,
      turnId: turn.id,
      tool: "vm_delete",
      outcome: "refused",
      kind: "change",
      reason: "policy",
    });
    rig.advance(1000);
    const found = await evalCaseMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found.map((f) => f.facts.failure).sort()).toEqual(["call-refused", "plan-rejected"]);
    expect(found.find((f) => f.facts.failure === "plan-rejected")?.evidence).toEqual([
      { seq: proposed.seq, hash: proposed.hash },
    ]);
    expect(found.find((f) => f.facts.failure === "call-refused")?.proposal.action).toEqual({
      kind: "eval-case-draft",
      request: { from: "audit", seq: refused.seq },
    });

    rig.store.seed("plan", plan("approved"));
    const again = await evalCaseMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(again.map((f) => f.facts.failure)).toEqual(["call-refused"]);
  });

  it("ignores refused rows outside a conversation", async () => {
    const rig = createRig();
    await rig.row({ outcome: "refused", kind: "change", tool: "vm_delete" });
    rig.advance(1000);
    expect(await evalCaseMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("marks a finding tainted when its turn was a tainted one", async () => {
    const rig = createRig();
    const row = await seedTurn(
      rig,
      makeAnswer({ abstainReason: "no-support", handles: [handle("S1")] }),
    );
    rig.advance(1000);
    const found = await evalCaseMiner.mine(
      await windowOf(rig),
      ctxOf(rig, { turnTainted: (id) => id === row.turnId }),
    );
    expect(found[0]?.tainted).toBe(true);
  });

  it("Accept creates an eval-case-draft that validates, and only the operator can", async () => {
    const rig = createRig();
    await seedTurn(rig, makeAnswer({ abstainReason: "no-support", handles: [handle("S1")] }));
    rig.advance(1000);
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "eval-cases" }, ["eval-cases"]);
    const drafts = createEvalDraftService({
      store: rig.store,
      clock: rig.clock,
      registry: { replaceSet: () => undefined },
    });
    const inbox = createInboxService({
      store: rig.store,
      clock: rig.clock,
      hypervisorLabel: "Test hypervisor",
      backups: { state: () => backupState([]), refreshNow: async () => undefined },
      inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }) },
      kinds: [],
    });
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [evalCaseMiner],
      config,
    });
    const service = createRetroService({
      store: rig.store,
      clock: rig.clock,
      runner,
      audit: rig.audit,
      inbox,
      evalDrafts: drafts,
    });
    const out = await service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    // Nothing exists until the operator accepts.
    expect(await drafts.list(operator)).toEqual([]);
    const accepted = await service.accept(operator, out.run.id, "p1");
    const list = await drafts.list(operator);
    expect(list).toHaveLength(1);
    expect(accepted.proposal.resultId).toBe(list[0]?.id);
    expect(list[0]?.kind).toBe("answer");
    expect(evalDraftIssues(list[0]?.case ?? {})).toEqual([]);
    expect(list[0]?.case.tags).toContain("from-conversation");
  });
});
