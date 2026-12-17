// Spec 177 D5 over the server wiring: the guard's memory stage screens a proposal's wording, and a
// finding resting on a tainted turn is tainted. With no guard, behaviour is as before. Synthetic
// data only.
import {
  type Actor,
  ANSWER_SCHEMA_VERSION,
  type AnswerRecord,
  type AuditEntry,
  createAuditService,
  type LlmProviderPort,
  parseRetroConfig,
  RETRO_MINERS,
} from "@infra-plane/core";
import { createFakeGuard, FAKE_FLAG_MARKER } from "@infra-plane/guard-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { buildRetrospective } from "../src/retrospective-wiring.js";

const operator: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };
const CONV = "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000c1";
const NOW = new Date("2026-12-14T06:00:00.000Z");

const answer = (n: number): AnswerRecord =>
  ({
    id: `urn:infra-plane:answer:01900000-0000-7000-8000-00000000000${n}`,
    version: 1,
    createdAt: new Date("2026-12-14T05:00:00.000Z"),
    schema: ANSWER_SCHEMA_VERSION,
    conversationId: CONV,
    turn: n,
    actorKey: "operator:https://idp.test|op-1",
    actor: operator,
    question: "How do I restore demo-web from backup?",
    state: "abstained",
    sources: { routed: ["docs"], timedOut: [], failed: [] },
    handles: [
      {
        handle: "S1",
        source: "docs",
        itemId: "runbook",
        ref: { locator: "runbook", version: "v1", url: null },
        updatedAt: "2026-01-01T00:00:00.000Z",
        kind: "document",
        title: "runbook",
        chunkText: "chunk",
        carried: false,
      },
    ],
    sentences: [],
    retracted: false,
    abstainReason: "no-support",
    level3: "finished",
    finishedAt: "2026-12-14T05:00:01.000Z",
    cutOff: false,
    budgetSkipped: [],
  }) as unknown as AnswerRecord;

const llmSaying = (title: string): LlmProviderPort =>
  ({
    capabilities: () => ({}),
    complete: async () => JSON.stringify({ title, body: "Draft an eval case for this turn." }),
  }) as unknown as LlmProviderPort;

const rig = async (opts: {
  taintTurn?: boolean;
  guard?: ReturnType<typeof createFakeGuard> | null;
  llm?: LlmProviderPort | null;
}) => {
  const store = createMemoryStore();
  const clock = () => NOW;
  const audit = createAuditService(store, clock, { readWindowSec: 0 });
  const a = answer(1);
  await store.put("answer", a);
  await audit.record({
    actor: operator,
    surface: "ui",
    tool: "vm_status",
    target: { vmid: 900 },
    outcome: "succeeded",
    kind: "read",
    via: "assistant",
    conversationId: a.conversationId,
    turnId: a.id,
    ...(opts.taintTurn
      ? {
          guard: {
            taint: "tainted" as const,
            verdicts: [],
          },
        }
      : {}),
  });
  const config = parseRetroConfig(
    { IP_RETRO_MINERS: "eval-cases" },
    RETRO_MINERS.map((m) => m.id),
  ).config;
  const retro = buildRetrospective({
    config: { retro: config, timeZone: "UTC" },
    store,
    clock: () => new Date(NOW.getTime() + 1000),
    audit,
    inbox: { openResearch: async () => ({}) as never },
    evalDrafts: { create: async () => ({}) as never },
    llm: opts.llm ?? null,
    guard: opts.guard ?? null,
  });
  if (!retro) throw new Error("no retrospective built");
  const out = await retro.service.runNow(operator);
  if (out.state !== "complete") throw new Error(`run ${out.state}`);
  return out.run.proposals;
};

describe("retrospective guard wiring (spec 177 D5, spec 173)", () => {
  it("with no guard, nothing is screened and nothing is tainted by its turn", async () => {
    const p = await rig({ taintTurn: true, llm: llmSaying(`Look ${FAKE_FLAG_MARKER}`) });
    expect(p).toHaveLength(1);
    expect(p[0]?.tainted).toBe(false);
  });

  it("taints a finding whose turn was tainted", async () => {
    const guard = createFakeGuard();
    const p = await rig({ taintTurn: true, guard });
    expect(p[0]?.tainted).toBe(true);
    expect(p[0]?.taintReasons).toContain("A source row was in a tainted turn.");
  });

  it("leaves a clean turn with clean wording untainted, and screens as the memory stage", async () => {
    const guard = createFakeGuard();
    const p = await rig({ guard });
    expect(p[0]?.tainted).toBe(false);
    expect(guard.calls.length).toBeGreaterThan(0);
    expect(guard.calls[0]?.stage).toBe("memory");
    expect(guard.calls[0]?.origin).toEqual({
      kind: "memory-proposal",
      id: "retrospective:eval-case",
    });
  });

  it("taints a proposal when the guard flags its wording", async () => {
    const guard = createFakeGuard();
    const p = await rig({ guard, llm: llmSaying(`Restore check ${FAKE_FLAG_MARKER}`) });
    expect(p[0]?.tainted).toBe(true);
    expect(p[0]?.taintReasons.join(" ")).toContain("fake flag marker");
  });
});
