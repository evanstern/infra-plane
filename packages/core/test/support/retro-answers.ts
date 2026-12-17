// Synthetic answer records and the audit rows that tie them to a window (spec 177 miners).
import type { AnswerRecord } from "../../src/domain/answer.js";
import { ANSWER_SCHEMA_VERSION } from "../../src/domain/answer.js";
import type { AuditEntry } from "../../src/index.js";
import { operator, type Rig } from "./retro-fixtures.js";

export const CONV = "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000c1";

let n = 0;
export const answerId = (): string =>
  `urn:infra-plane:answer:01900000-0000-7000-8000-${String(++n).padStart(12, "0")}`;

export const makeAnswer = (over: Partial<AnswerRecord> = {}): AnswerRecord => ({
  id: over.id ?? answerId(),
  version: 1,
  createdAt: new Date("2026-12-14T05:00:00.000Z"),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: CONV,
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "How do I restore demo-web from backup?",
  state: "abstained",
  sources: { routed: ["docs"], timedOut: [], failed: [] },
  handles: [],
  sentences: [],
  retracted: false,
  abstainReason: "no-hits",
  level3: "finished",
  finishedAt: "2026-12-14T05:00:01.000Z",
  cutOff: false,
  budgetSkipped: [],
  ...over,
});

/** Stores the answer and writes one assistant audit row for its turn; returns the row. */
export const seedTurn = async (
  rig: Rig,
  answer: AnswerRecord,
  row: Partial<Parameters<Rig["row"]>[0]> = {},
): Promise<AuditEntry> => {
  rig.store.seed("answer", answer);
  return rig.row({
    via: "assistant",
    conversationId: answer.conversationId,
    turnId: answer.id,
    ...row,
  });
};
