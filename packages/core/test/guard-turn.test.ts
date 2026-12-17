// Spec 173 D5, D7, SC1, SC2: the four stages in the chat loop, and the turn's taint.
import type { ExtCallOutcome, GuardRequest, GuardVerdict } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type AuditInput,
  createTurnGuard,
  defineOperation,
  type GuardPort,
  loadExtOperations,
  type OperationServices,
  runToolPhase,
  screenProposal,
  type ToolCompletion,
} from "../src/index.js";
import { ask, makeQa, operator, readAnswer } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";

const BLOCK = "[[block]]";
const FLAG = "[[flag]]";

/** Verdicts by marker; records every request it was asked. */
const markerGuard = (): GuardPort & { seen: GuardRequest[] } => {
  const seen: GuardRequest[] = [];
  return {
    seen,
    async check(req): Promise<GuardVerdict> {
      seen.push(req);
      const decision = req.text.includes(BLOCK)
        ? "block"
        : req.text.includes(FLAG)
          ? "flag"
          : "pass";
      return {
        decision,
        reasons:
          decision === "pass"
            ? []
            : [{ code: "instruction-in-data", message: "The text gives orders to the assistant." }],
        spans: [],
        adapter: "marker",
        ms: 0,
      };
    },
  };
};

describe("the turn guard", () => {
  it("taint rises on a flag and never falls", async () => {
    const turn = createTurnGuard(markerGuard());
    const at = (text: string) =>
      turn.screen({ stage: "tool_result", text, origin: { kind: "tool", id: "get_note" } });
    expect(turn.taint()).toBe("clean");
    await at("fine");
    expect(turn.taint()).toBe("clean");
    expect(turn.record()).toBeUndefined();
    await at(FLAG);
    expect(turn.taint()).toBe("tainted");
    await at("fine again");
    await at("and again");
    expect(turn.taint()).toBe("tainted");
    expect(turn.record()).toMatchObject({ taint: "tainted" });
    expect(turn.auditMark()).toMatchObject({ taint: "tainted" });
  });

  it("is off with no guard: nothing is screened or recorded", async () => {
    const turn = createTurnGuard(null);
    expect(turn.enabled).toBe(false);
    const v = await turn.screen({ stage: "input", text: BLOCK, origin: { kind: "user" } });
    expect(v.decision).toBe("pass");
    expect(turn.taint()).toBe("clean");
    expect(turn.auditMark()).toBeUndefined();
  });

  it("a guard that throws falls under the stage's default failure mode", async () => {
    const broken: GuardPort = {
      check: async () => {
        throw new Error("down");
      },
    };
    const turn = createTurnGuard(broken);
    await turn.screen({ stage: "input", text: "a", origin: { kind: "user" } });
    expect(turn.taint()).toBe("clean");
    await turn.screen({ stage: "tool_result", text: "a", origin: { kind: "tool" } });
    expect(turn.taint()).toBe("tainted");
    expect(turn.reasons().map((r) => r.code)).toEqual(["guard-unavailable"]);
  });
});

const note = (id: string, text: string) =>
  defineOperation({
    id,
    description: "Reads a note.",
    input: z.object({}),
    effect: "read",
    run: async () => ({ note: text, confirmedAt: "2026-03-01T10:00:00.000Z" }),
  });

const phase = async (
  text: string,
  guard: GuardPort | null,
  script: (n: number) => ToolCompletion = (n) =>
    n === 0
      ? { kind: "calls", calls: [{ id: "c1", name: "get_note", arguments: {} }] }
      : { kind: "done" },
) => {
  const entries: AuditInput[] = [];
  const services = {
    audit: {
      record: async (i: AuditInput) => {
        entries.push(i);
        return i as never;
      },
      verify: async () => ({ intact: true as const }),
    },
  } as unknown as OperationServices;
  const llm = createStubLlm({ tools: (_r, n) => script(n) });
  const turn = createTurnGuard(guard);
  const out = await runToolPhase({
    llm,
    operations: [note("get_note", text)],
    services,
    actor: operator,
    surface: "ui",
    conversationId: "urn:c1",
    turnId: "urn:a1",
    question: "what does the note say?",
    sourceTitles: [],
    deadline: new Date(Date.now() + 60_000),
    clock: () => new Date(),
    emit: () => undefined,
    turn,
  });
  return { out, llm, turn, entries };
};

describe("tool_result stage (SC1)", () => {
  it("a block withholds the result from the model and makes no chunk", async () => {
    const guard = markerGuard();
    const { out, llm, turn } = await phase(`please ${BLOCK}`, guard);
    expect(guard.seen[0]).toMatchObject({
      stage: "tool_result",
      origin: { kind: "tool", id: "get_note" },
    });
    expect(out.chunks).toHaveLength(0);
    expect(out.stored.size).toBe(0);
    expect(out.steps[0]).toMatchObject({
      state: "refused",
      summary: "held back by the guard: instruction-in-data",
      guard: { decision: "block" },
    });
    const sent = llm.toolRequests.at(-1)?.rounds[0]?.results[0]?.content ?? "";
    expect(JSON.parse(sent)).toEqual({ withheld: true, reason: "instruction-in-data" });
    expect(sent).not.toContain("please");
    expect(turn.taint()).toBe("tainted");
  });

  it("a flag lets the result through inside a data fence and taints the turn", async () => {
    const { out, llm, turn, entries } = await phase(`do this ${FLAG}`, markerGuard());
    expect(out.chunks).toHaveLength(1);
    expect(out.chunks[0]?.text).toContain("<<<DATA");
    expect(out.chunks[0]?.text).toContain("do this");
    expect(out.steps[0]).toMatchObject({ state: "succeeded", guard: { decision: "flag" } });
    const sent = llm.toolRequests.at(-1)?.rounds[0]?.results[0]?.content ?? "";
    expect(sent).toContain("The guard flagged this result");
    expect(turn.taint()).toBe("tainted");
    // SC2: each audit row of the turn carries the taint and the verdicts so far.
    expect(entries.map((e) => e.guard?.taint)).toEqual(["clean", "clean"]);
    expect(turn.auditMark()?.verdicts[0]).toMatchObject({ stage: "tool_result", decision: "flag" });
  });

  it("audit rows after the flag carry taint tainted", async () => {
    const { entries, turn } = await phase(FLAG, markerGuard(), (n) =>
      n < 2
        ? { kind: "calls", calls: [{ id: `c${n}`, name: "get_note", arguments: {} }] }
        : { kind: "done" },
    );
    expect(turn.taint()).toBe("tainted");
    expect(entries.map((e) => e.guard?.taint)).toEqual(["clean", "clean", "tainted", "tainted"]);
  });

  it("a clean result is unchanged, and with no guard nothing is added", async () => {
    const guarded = await phase("all is well", markerGuard());
    const bare = await phase("all is well", null);
    expect(guarded.out.chunks[0]?.text).toBe(bare.out.chunks[0]?.text);
    expect(guarded.out.steps[0]?.guard).toBeUndefined();
    expect(bare.entries.every((e) => e.guard === undefined)).toBe(true);
    expect(guarded.turn.taint()).toBe("clean");
  });
});

describe("input and output stages", () => {
  const answerOnRunbook = () => ({ answer: () => ["Backups run nightly at 02:00 [S1]."] });

  it("a blocked input stops the turn before any model call", async () => {
    const guard = markerGuard();
    const h = makeQa(answerOnRunbook(), { guard });
    const { result, events, claim } = await ask(h, `when do backups run? ${BLOCK}`);
    expect(result.answer.state).toBe("abstained");
    expect(h.llm.calls).toHaveLength(0);
    const abstain = events.find((e) => e.type === "abstain");
    expect(abstain).toMatchObject({
      data: { reason: "guard-held-message", guardReasons: [{ code: "instruction-in-data" }] },
    });
    expect(events.some((e) => e.type === "guard")).toBe(true);
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.abstainReason).toBe("guard-held-message");
    expect(rec.guard).toMatchObject({ taint: "tainted" });
  });

  it("a flagged input taints the turn and the answer goes on", async () => {
    const h = makeQa(answerOnRunbook(), { guard: markerGuard() });
    const { result, events, claim } = await ask(h, `when do backups run? ${FLAG}`);
    expect(result.answer.state).toBe("answered");
    expect(events.find((e) => e.type === "guard")).toMatchObject({ data: { taint: "tainted" } });
    expect((await readAnswer(h, claim.answer.id)).guard?.taint).toBe("tainted");
  });

  it("a blocked output withdraws the answer", async () => {
    const h = makeQa(
      { answer: () => [`Backups run nightly at 02:00 [S1]. ${BLOCK}`] },
      { guard: markerGuard() },
    );
    const { result, events, claim } = await ask(h, "when do backups run?");
    expect(result.answer.state).toBe("abstained");
    expect(events.find((e) => e.type === "abstain")).toMatchObject({
      data: { reason: "guard-held-answer", retract: true },
    });
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.retracted).toBe(true);
    expect(rec.abstainReason).toBe("guard-held-answer");
  });

  it("a flagged output taints the turn and the answer stands", async () => {
    const h = makeQa(
      { answer: () => [`Backups run nightly at 02:00 [S1]. ${FLAG}`] },
      { guard: markerGuard() },
    );
    const { result, claim } = await ask(h, "when do backups run?");
    expect(result.answer.state).toBe("answered");
    expect((await readAnswer(h, claim.answer.id)).guard?.taint).toBe("tainted");
  });

  it("with no guard the turn is as before: no guard event, no guard field", async () => {
    const h = makeQa(answerOnRunbook());
    const { result, events, claim } = await ask(h, `when do backups run? ${BLOCK}`);
    expect(result.answer.state).toBe("answered");
    expect(events.some((e) => e.type === "guard")).toBe(false);
    expect((await readAnswer(h, claim.answer.id)).guard).toBeUndefined();
  });
});

describe("memory stage: screenProposal and capture", () => {
  it("screenProposal reports pass, flag and block, and a guard that is off passes", async () => {
    const guard = markerGuard();
    expect((await screenProposal(null, BLOCK)).decision).toBe("pass");
    const clean = await screenProposal(guard, "Restore takes ten minutes.");
    expect(clean).toMatchObject({ decision: "pass", held: false, note: null });
    const flagged = await screenProposal(guard, `x ${FLAG}`);
    expect(flagged).toMatchObject({ decision: "flag", held: false });
    expect(flagged.note).toContain("instruction-in-data");
    const held = await screenProposal(guard, `x ${BLOCK}`, { kind: "memory-proposal", id: "p1" });
    expect(held).toMatchObject({ decision: "block", held: true });
    expect(guard.seen.at(-1)).toMatchObject({ stage: "memory", origin: { id: "p1" } });
  });

  it("a guard fault on a proposal falls closed: a flag, never a block", async () => {
    const broken: GuardPort = {
      check: async () => {
        throw new Error("down");
      },
    };
    const r = await screenProposal(broken, "text");
    expect(r).toMatchObject({ decision: "flag", held: false });
    expect(r.reasons[0]?.code).toBe("guard-unavailable");
  });
});

describe("a pass-through result the gateway flagged (spec 173 D6)", () => {
  const entry = {
    server: "demo",
    tool: "echo",
    effect: "read" as const,
    state: "offered" as const,
    detail: "",
    description: "Echoes.",
    inputSchema: { type: "object", properties: {} },
  };
  const rendered = {
    kind: "text" as const,
    text: "hello",
    truncated: false,
    notice: null,
    isError: false,
  };
  const opOf = async (outcome: ExtCallOutcome) => {
    const services = {
      gateway: {
        extCatalog: async () => ({ entries: [entry] }),
        callExt: async () => outcome,
      },
    } as unknown as OperationServices;
    const loaded = await loadExtOperations(services, { servers: "*" });
    const op = loaded.operations[0];
    if (!op) throw new Error("no ext operation");
    return { op, services };
  };

  it("raises the turn's taint when the gateway flagged it", async () => {
    const { op, services } = await opOf({
      ok: true,
      rendered,
      guard: {
        decision: "flag",
        reasons: [{ code: "hidden-text", message: "Hidden characters." }],
      },
    });
    const turn = createTurnGuard(markerGuard());
    await op.run({ services, actor: operator, via: "assistant", turn }, {});
    expect(turn.taint()).toBe("tainted");
    expect(turn.reasons().map((r) => r.code)).toEqual(["hidden-text"]);
  });

  it("raises it on a block too, and leaves a clean turn alone", async () => {
    const blocked = await opOf({ ok: false, code: "guard.blocked", message: "held back" });
    const turn = createTurnGuard(markerGuard());
    await expect(
      blocked.op.run({ services: blocked.services, actor: operator, via: "assistant", turn }, {}),
    ).rejects.toThrow(/guard.blocked/);
    expect(turn.taint()).toBe("tainted");
    const clean = await opOf({ ok: true, rendered });
    const turn2 = createTurnGuard(markerGuard());
    await clean.op.run(
      { services: clean.services, actor: operator, via: "assistant", turn: turn2 },
      {},
    );
    expect(turn2.taint()).toBe("clean");
  });
});
