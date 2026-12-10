// Shared Q&A test harness: mini store, stub model, stub sources, real query path.
import { createQa, type Qa, type QaEvent, type QaOptions } from "../../src/app/qa.js";
import type { AnswerRecord } from "../../src/domain/answer.js";
import type { Actor } from "../../src/domain/audit.js";
import { createMiniStore, type MiniStore } from "./mini-store.js";
import { createStubLlm, type StubLlm, type StubLlmOptions } from "./stub-llm.js";
import { createStubSource, type StubSource } from "./stub-source.js";

export const operator: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };
export const otherOperator: Actor = {
  kind: "operator",
  subject: "op-2",
  issuer: "https://idp.test",
};
export const agent: Actor = { kind: "agent", keyId: "key-1" };

export const RUNBOOK = "Backups run nightly at 02:00. A restore takes ten minutes to finish.";
export const NETWORK = "The gateway address is configured on the edge router. Routing is static.";

export interface QaHarness {
  qa: Qa;
  store: MiniStore;
  llm: StubLlm;
  docs: StubSource;
  live: StubSource;
}

export const makeQa = (llm: StubLlmOptions = {}, over: Partial<QaOptions> = {}): QaHarness => {
  const store = createMiniStore();
  const stub = createStubLlm(llm);
  const docs = createStubSource({
    name: "docs",
    items: [
      { id: "runbook", title: "Backup runbook", content: RUNBOOK },
      { id: "network", title: "Network notes", content: NETWORK },
    ],
  });
  const live = createStubSource({
    name: "hypervisor",
    kind: "live",
    items: [{ id: "inventory", title: "Inventory", content: "vm-1 running node-a" }],
    hitIds: [],
  });
  const qa = createQa({
    store,
    llm: stub,
    sources: [docs, live],
    sourceDeadlineMs: 200,
    maxTurns: 10,
    clock: () => new Date(),
    judgeDeadlineMs: 500,
    ...over,
  });
  return { qa, store, llm: stub, docs, live };
};

export const collect = (): { events: QaEvent[]; emit: (e: QaEvent) => void } => {
  const events: QaEvent[] = [];
  return { events, emit: (e) => events.push(e) };
};

/** Claims and runs one turn; returns the events and the stream-phase result. */
export const ask = async (
  h: QaHarness,
  question: string,
  opts: { actor?: Actor; conversationId?: string | null } = {},
) => {
  const claim = await h.qa.claim(opts.actor ?? operator, {
    question,
    conversationId: opts.conversationId ?? null,
  });
  const sink = collect();
  const result = await h.qa.run(claim, sink.emit);
  return { claim, result, events: sink.events, level3: result.level3 };
};

export const typesOf = (events: readonly QaEvent[]): string[] => events.map((e) => e.type);

export const readAnswer = async (h: QaHarness, id: string): Promise<AnswerRecord> => {
  const rec = await h.store.get<AnswerRecord>("answer", id);
  if (!rec) throw new Error(`no answer ${id}`);
  return rec;
};
