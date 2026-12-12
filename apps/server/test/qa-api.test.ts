// POST /api/qa/turns (TASK-13 T033): refusals before the stream, the events, the audit trail.

import { HEARTBEAT_MS } from "@infra-plane/api";
import type { AnswerRecord, AuditEntry, ConversationRecord, PageResult } from "@infra-plane/core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

let h: Harness;
const fixture = qaFixture({}, { maxTurns: 3 });
beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
});
afterAll(async () => {
  await h.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const postTurn = (op: Operator, body: unknown) =>
  h.app.request("/api/qa/turns", {
    method: "POST",
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
const askAudits = async (): Promise<AuditEntry[]> =>
  (await h.audits()).filter((a) => a.tool === "qa.ask");

describe("POST /api/qa/turns", () => {
  it("streams turn, sources, checked sentences, verdicts and done; audits once with the question", async () => {
    const op = await signInOperator();
    const before = (await askAudits()).length;
    const res = await postTurn(op, { question: "how long do restores take?" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = parseSse(await res.text());
    const names = events.map((e) => e.event);
    expect(names.slice(0, 2)).toEqual(["turn", "sources"]);
    expect(names.at(-1)).toBe("done");
    expect(names.filter((n) => n === "sentence")).toHaveLength(2);
    expect(names.filter((n) => n === "verdict")).toHaveLength(2);
    expect(names.indexOf("sentence")).toBeLessThan(names.indexOf("verdict"));
    const turn = events[0]?.data;
    expect(turn).toMatchObject({ turn: 1 });
    expect(events[1]?.data).toEqual({
      searched: ["docs", "hypervisor"],
      timedOut: [],
      failed: [],
      optedIn: [],
    });
    const first = events.find((e) => e.event === "sentence")?.data;
    expect(first.text).toBe("Restores take ten minutes [S1].");
    expect(first.citations[0]).toMatchObject({
      handle: "S1",
      source: "docs",
      title: "Restore runbook",
      kind: "document",
      level1: "pass",
      level3: "checking",
    });
    expect(first.citations[0].ref.url).toContain("example.internal");
    expect(events.at(-1)?.data).toEqual({ answerId: turn.answerId, cutOff: false });
    // A supported verdict carries no reason.
    expect(events.filter((e) => e.event === "verdict").map((e) => e.data.reason)).toEqual([
      null,
      null,
    ]);

    const rec = await settledAnswer(h, turn.answerId);
    expect(rec).toMatchObject({ state: "answered", level3: "finished" });
    const entries = await askAudits();
    expect(entries).toHaveLength(before + 1);
    const entry = entries.at(-1) as AuditEntry;
    expect(entry).toMatchObject({
      surface: "ui",
      outcome: "succeeded",
      target: { answerId: turn.answerId, conversationId: turn.conversationId },
    });
    // Principle III: the question text stays in the arguments.
    expect(entry.args).toMatchObject({ question: "how long do restores take?" });
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });

  it("sends cutOff true in done when the model stops at the length limit", async () => {
    fixture.llm.script({
      match: "truncated",
      deltas: ["Restores take ten minutes ", "[S1]."],
      stopReason: "length",
    });
    const op = await signInOperator();
    const events = parseSse(
      await (await postTurn(op, { question: "how long do restores take, truncated?" })).text(),
    );
    expect(events.at(-1)?.event).toBe("done");
    expect(events.at(-1)?.data).toMatchObject({ cutOff: true });
    const rec = await settledAnswer(h, events[0]?.data.answerId);
    expect(rec.cutOff).toBe(true);
  });

  it("sends the not-verified reason on the verdict event and in the review API", async () => {
    fixture.llm.script({ match: "zqreason", deltas: ["Reasons exist here [S1]."] });
    fixture.llm.script({ match: "Reasons exist here", deltas: ["maybe"] }, "judge");
    const op = await signInOperator();
    const events = parseSse(await (await postTurn(op, { question: "restores zqreason" })).text());
    const verdict = events.find((e) => e.event === "verdict");
    expect(verdict?.data).toMatchObject({ level3: "not-verified", reason: "parse" });
    const turn = events[0]?.data;
    await settledAnswer(h, turn.answerId);
    const res = await h.app.request(
      `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}`,
      { headers: { cookie: `ip_session=${op.cookie}` } },
    );
    const body = (await res.json()) as {
      turns: Array<{ sentences: Array<{ citations: Array<Record<string, unknown>> }> }>;
    };
    expect(body.turns[0]?.sentences[0]?.citations[0]).toMatchObject({
      level3: "not-verified",
      level3Reason: "parse",
    });
  });

  it("continues a conversation and carries the handle", async () => {
    const op = await signInOperator();
    const t1 = parseSse(
      await (await postTurn(op, { question: "how long do restores take?" })).text(),
    );
    const conversationId = t1[0]?.data.conversationId;
    const res = await postTurn(op, { question: "restores again", conversationId });
    expect(res.status).toBe(200);
    const t2 = parseSse(await res.text());
    expect(t2[0]?.data).toMatchObject({ turn: 2, conversationId });
    const rec = await settledAnswer(h, t2[0]?.data.answerId);
    // The runbook chunk was carried (S1), and this turn's new chunk got a new number.
    expect(rec.handles.map((x) => [x.handle, x.carried])[0]).toEqual(["S1", true]);
  });

  it("abstains with an event, not a refusal, when nothing is found", async () => {
    const op = await signInOperator();
    const res = await postTurn(op, { question: "zebra migration" });
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    expect(events.map((e) => e.event)).toEqual(["turn", "sources", "abstain", "done"]);
    expect(events[2]?.data).toEqual({
      reason: "no-hits",
      searched: ["docs", "hypervisor"],
      retract: false,
    });
  });

  it("sends a late abstention after the sentences, with retract true and no verdicts", async () => {
    fixture.llm.script({ match: "zqretract", deltas: ["Pigs fly [S9]."] });
    const op = await signInOperator();
    const res = await postTurn(op, { question: "restores zqretract" });
    const events = parseSse(await res.text());
    expect(events.map((e) => e.event)).toEqual(["turn", "sources", "sentence", "abstain", "done"]);
    expect(events[3]?.data).toEqual({
      reason: "all-citations-failed",
      searched: ["docs", "hypervisor"],
      retract: true,
    });
    const answerId = events[0]?.data.answerId as string;
    const rec = await h.store.get<AnswerRecord>("answer", answerId);
    expect(rec).toMatchObject({
      state: "abstained",
      retracted: true,
      abstainReason: "all-citations-failed",
    });
  });

  it("names a timed-out source in the sources event and still answers", async () => {
    fixture.live.setSlow(true);
    try {
      const op = await signInOperator();
      const res = await postTurn(op, { question: "how long do restores take?" });
      const events = parseSse(await res.text());
      expect(events[1]).toMatchObject({
        event: "sources",
        data: { searched: ["docs", "hypervisor"], timedOut: ["hypervisor"], failed: [] },
      });
      expect(events.map((e) => e.event)).toContain("sentence");
      expect(events.some((e) => e.event === "abstain")).toBe(false);
      await settledAnswer(h, events[0]?.data.answerId as string);
    } finally {
      fixture.live.setSlow(false);
    }
  });

  it("abstains with sources-down when every source failed, naming each as failed", async () => {
    fixture.docs.setDown(true);
    fixture.live.setDown(true);
    try {
      const op = await signInOperator();
      const res = await postTurn(op, { question: "how long do restores take?" });
      const events = parseSse(await res.text());
      expect(events.map((e) => e.event)).toEqual(["turn", "sources", "abstain", "done"]);
      expect(events[1]?.data).toEqual({
        searched: ["docs", "hypervisor"],
        timedOut: [],
        failed: ["docs", "hypervisor"],
        optedIn: [],
      });
      expect(events[2]?.data).toMatchObject({ reason: "sources-down", retract: false });
    } finally {
      fixture.docs.setDown(false);
      fixture.live.setDown(false);
    }
  });

  it("sends an error event when the model is down", async () => {
    const down = qaFixture({}, { llm: null });
    const h2 = await startHarness({ qa: down.qa });
    try {
      const r = await signIn(h2, "operator@example.internal");
      const ctx = await h2.app.request("/__test/web-context", {
        headers: { cookie: `ip_session=${r.cookie}` },
      });
      const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
      const res = await h2.app.request("/api/qa/turns", {
        method: "POST",
        headers: {
          cookie: `ip_session=${r.cookie}`,
          origin: ORIGIN,
          "x-csrf-token": csrf,
          "content-type": "application/json",
        },
        body: JSON.stringify({ question: "how long do restores take?" }),
      });
      const events = parseSse(await res.text());
      expect(events.at(-2)).toMatchObject({ event: "error", data: { code: "model-unavailable" } });
      expect(events.at(-1)?.event).toBe("done");
    } finally {
      await h2.close();
    }
  });
});

describe("stream lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes a heartbeat comment while the stream is quiet, and stops it after done", async () => {
    fixture.llm.script({
      match: "zqquiet",
      deltas: ["Restores take ten minutes [S1]."],
      delayMs: 250,
    });
    // Only the interval is faked, so the stream's own timing stays real.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const op = await signInOperator();
    const res = await postTurn(op, { question: "restores zqquiet" });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let text = "";
    const first = await reader.read();
    text += decoder.decode(first.value);
    expect(text).toContain('"type":"start"');
    expect(text).not.toContain(": heartbeat");
    vi.advanceTimersByTime(HEARTBEAT_MS);
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value);
    }
    expect(text).toContain(": heartbeat\n\n");
    // The heartbeat never splits a frame: every block is a comment or a whole data frame.
    for (const block of text.split("\n\n").filter((b) => b.trim() !== "")) {
      expect(block.startsWith(":") || /^data: .*$/.test(block)).toBe(true);
    }
    // The finish chunk is the last chunk, then the stream's [DONE].
    const blocks = text.trimEnd().split("\n\n");
    expect(blocks.at(-2)).toMatch(/^data: \{"type":"finish"/);
    expect(blocks.at(-1)).toBe("data: [DONE]");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("finishes the turn, records it and audits it once when the client leaves mid-answer", async () => {
    fixture.llm.script({
      match: "zqabort",
      deltas: ["Restores take ten minutes [S1]. ", "The runbook says ten minutes [S1]."],
      delayMs: 100,
    });
    const op = await signInOperator();
    const before = (await askAudits()).length;
    const res = await postTurn(op, { question: "restores zqabort" });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes('"type":"data-sentence"')) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error("stream ended before the first sentence");
      text += decoder.decode(chunk.value);
    }
    await reader.cancel();
    const turn = parseSse(text)[0]?.data;
    const rec = await settledAnswer(h, turn.answerId);
    expect(rec.state).toBe("answered");
    expect(["finished", "deadline"]).toContain(rec.level3);
    const conv = (await h.store.get<ConversationRecord>(
      "conversation",
      turn.conversationId,
    )) as ConversationRecord;
    expect(conv.runningAnswerId).toBeNull();
    const entries = (await askAudits()).slice(before);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      outcome: "succeeded",
      target: { answerId: turn.answerId },
    });
  });
});

describe("refusals", () => {
  const refused = async (reason: RegExp, question: string) => {
    const entry = (await askAudits()).at(-1) as AuditEntry;
    expect(entry).toMatchObject({ outcome: "refused" });
    expect(entry.reason).toMatch(reason);
    expect(entry.args).toMatchObject({ question });
  };

  it("400 for an empty or over-long question", async () => {
    const op = await signInOperator();
    const empty = await postTurn(op, { question: "  " });
    expect(empty.status).toBe(400);
    await refused(/empty/, "  ");
    const long = "q".repeat(2001);
    expect((await postTurn(op, { question: long })).status).toBe(400);
    expect((await postTurn(op, {})).status).toBe(400);
    expect((await postTurn(op, { question: "x", conversationId: 7 })).status).toBe(400);
  });

  it("404 for an unknown conversation, audited with the question", async () => {
    const op = await signInOperator();
    const res = await postTurn(op, {
      question: "restores?",
      conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000aa",
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not-found" } });
    await refused(/no such conversation/, "restores?");
  });

  it("403 for another actor's conversation", async () => {
    const op = await signInOperator();
    const id = "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000bb";
    await h.store.put<ConversationRecord>("conversation", {
      id,
      version: 1,
      createdAt: new Date(),
      actorKey: "agent:someone-else",
      actor: { kind: "agent", keyId: "someone-else" },
      lastTurn: 1,
      lastHandle: 0,
      runningAnswerId: null,
      firstQuestion: "x",
      lastTurnAt: new Date().toISOString(),
    });
    const res = await postTurn(op, { question: "restores?", conversationId: id });
    expect(res.status).toBe(403);
    await refused(/another actor/, "restores?");
  });

  it("409 while a turn runs, and at the turn limit", async () => {
    const op = await signInOperator();
    const t1 = parseSse(
      await (await postTurn(op, { question: "how long do restores take?" })).text(),
    );
    const conversationId = t1[0]?.data.conversationId as string;
    const conv = (await h.store.get<ConversationRecord>(
      "conversation",
      conversationId,
    )) as ConversationRecord;
    await h.store.compareAndSet("conversation", conversationId, conv.version, {
      ...conv,
      version: conv.version + 1,
      runningAnswerId: "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000cc",
    });
    const running = await postTurn(op, { question: "restores?", conversationId });
    expect(running.status).toBe(409);
    expect(await running.json()).toMatchObject({ error: { code: "turn-running" } });
    await refused(/still running/, "restores?");

    // Free it again and fill the three-turn limit.
    const cur = (await h.store.get<ConversationRecord>(
      "conversation",
      conversationId,
    )) as ConversationRecord;
    await h.store.compareAndSet("conversation", conversationId, cur.version, {
      ...cur,
      version: cur.version + 1,
      runningAnswerId: null,
    });
    await (await postTurn(op, { question: "restores 2", conversationId })).text();
    await (await postTurn(op, { question: "restores 3", conversationId })).text();
    const limit = await postTurn(op, { question: "restores 4", conversationId });
    expect(limit.status).toBe(409);
    expect(await limit.json()).toMatchObject({ error: { code: "turn-limit" } });
    await refused(/limit/, "restores 4");
  });

  it("needs a session and the CSRF token", async () => {
    expect(
      (
        await h.app.request("/api/qa/turns", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: "x" }),
        })
      ).status,
    ).toBe(401);
    const op = await signInOperator();
    const res = await h.app.request("/api/qa/turns", {
      method: "POST",
      headers: {
        cookie: `ip_session=${op.cookie}`,
        origin: ORIGIN,
        "content-type": "application/json",
      },
      body: JSON.stringify({ question: "x" }),
    });
    expect(res.status).toBe(403);
  });

  it("every turn has exactly one answer record and one audit entry (SC-006)", async () => {
    const answers: AnswerRecord[] = [];
    let cursor: string | null = null;
    do {
      const page: PageResult<AnswerRecord> = await h.store.query<AnswerRecord>(
        "answer",
        {},
        { limit: 100, ...(cursor ? { cursor } : {}) },
      );
      answers.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    const succeeded = (await askAudits()).filter((a) => a.outcome === "succeeded");
    expect(succeeded.length).toBe(answers.length);
    expect(new Set(succeeded.map((a) => (a.target as { answerId: string }).answerId))).toEqual(
      new Set(answers.map((a) => a.id)),
    );
  });
});

describe("GET /api/qa/answers/:id/freshness", () => {
  const getFreshness = (op: Operator, id: string) =>
    h.app.request(`/api/qa/answers/${encodeURIComponent(id)}/freshness`, {
      headers: { cookie: `ip_session=${op.cookie}` },
    });
  const freshAudits = async (): Promise<AuditEntry[]> =>
    (await h.audits()).filter((a) => a.tool === "qa.freshness");
  const ask = async (op: Operator): Promise<string> => {
    const events = parseSse(
      await (await postTurn(op, { question: "how long do restores take?" })).text(),
    );
    const answerId = events[0]?.data.answerId as string;
    await settledAnswer(h, answerId);
    return answerId;
  };

  it("is fresh, then stale with both versions after the source moves on; audits each call", async () => {
    const op = await signInOperator();
    const answerId = await ask(op);
    const before = (await freshAudits()).length;
    const fresh = await getFreshness(op, answerId);
    expect(fresh.status).toBe(200);
    expect(await fresh.json()).toEqual([
      {
        handle: "S1",
        source: "docs",
        state: "fresh",
        cited: "v1",
        current: { known: true, version: "v1" },
        versionBasis: "exact",
      },
    ]);
    fixture.docs.bumpVersion("runbook");
    try {
      const stale = (await (await getFreshness(op, answerId)).json()) as Array<
        Record<string, unknown>
      >;
      expect(stale[0]).toMatchObject({
        state: "stale",
        cited: "v1",
        current: { known: true, version: "v2" },
      });
    } finally {
      fixture.docs.bumpVersion("runbook"); // keep later tests independent of v1
    }
    const entries = await freshAudits();
    expect(entries).toHaveLength(before + 2);
    expect(entries.at(-1)).toMatchObject({
      surface: "ui",
      outcome: "succeeded",
      target: { answerId },
    });
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });

  it("shows version unknown when the source is down, without failing the call", async () => {
    const op = await signInOperator();
    const answerId = await ask(op);
    fixture.docs.setDown(true);
    try {
      const res = await getFreshness(op, answerId);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Array<Record<string, unknown>>;
      expect(body[0]).toMatchObject({ state: "unknown", current: { known: false } });
    } finally {
      fixture.docs.setDown(false);
    }
  });

  it("404 for an unknown or malformed id, audited as refused", async () => {
    const op = await signInOperator();
    const missing = await getFreshness(
      op,
      "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000ee",
    );
    expect(missing.status).toBe(404);
    expect((await getFreshness(op, "nope")).status).toBe(404);
    expect(await freshAudits().then((a) => a.at(-1))).toMatchObject({ outcome: "refused" });
  });

  it("lets an operator read the freshness of an agent's answer", async () => {
    const op = await signInOperator();
    const id = "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000ef";
    const mine = (await h.store.get<AnswerRecord>("answer", await ask(op))) as AnswerRecord;
    await h.store.put<AnswerRecord>("answer", {
      ...mine,
      id,
      version: 1,
      actorKey: "agent:someone-else",
      actor: { kind: "agent", keyId: "someone-else" },
    });
    const res = await getFreshness(op, id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject([{ handle: "S1", source: "docs" }]);
    expect(await freshAudits().then((a) => a.at(-1))).toMatchObject({ outcome: "succeeded" });
  });

  it("needs a session", async () => {
    expect((await h.app.request("/api/qa/answers/x/freshness")).status).toBe(401);
  });
});

describe("GET /api/qa/conversations", () => {
  const getJson = (op: Operator, path: string) =>
    h.app.request(path, { headers: { cookie: `ip_session=${op.cookie}` } });
  const reviewAudits = async (tool: string): Promise<AuditEntry[]> =>
    (await h.audits()).filter((a) => a.tool === tool);
  const askTurn = async (op: Operator, question: string, conversationId: string | null = null) => {
    const events = parseSse(await (await postTurn(op, { question, conversationId })).text());
    const turn = events[0]?.data as { answerId: string; conversationId: string };
    await settledAnswer(h, turn.answerId);
    return turn;
  };
  // A conversation an agent started, written straight into the store.
  const seedAgentConversation = async (op: Operator): Promise<string> => {
    const turn = await askTurn(op, "how long do restores take?");
    const conv = (await h.store.get<ConversationRecord>(
      "conversation",
      turn.conversationId,
    )) as ConversationRecord;
    const ans = (await h.store.get<AnswerRecord>("answer", turn.answerId)) as AnswerRecord;
    const actor = { kind: "agent", keyId: "agent-seeded" } as const;
    const convId = "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000a1";
    await h.store.put<ConversationRecord>("conversation", {
      ...conv,
      id: convId,
      version: 1,
      actorKey: "agent:agent-seeded",
      actor,
      firstQuestion: "an agent asked this",
    });
    await h.store.put<AnswerRecord>("answer", {
      ...ans,
      id: "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000a1",
      version: 1,
      conversationId: convId,
      actorKey: "agent:agent-seeded",
      actor,
      question: "an agent asked this",
    });
    return convId;
  };

  it("lists every conversation, an agent's too, newest first, and audits the call", async () => {
    const op = await signInOperator();
    const own = await askTurn(op, "how long do restores take?");
    const agentConv = await seedAgentConversation(op);
    const before = (await reviewAudits("qa.list_conversations")).length;
    const res = await getJson(op, "/api/qa/conversations");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{ conversationId: string; firstQuestion: string; turnCount: number }>;
      nextCursor: string | null;
    };
    const ids = body.items.map((i) => i.conversationId);
    expect(ids).toContain(own.conversationId);
    expect(ids).toContain(agentConv);
    expect(body.items.find((i) => i.conversationId === agentConv)).toMatchObject({
      firstQuestion: "an agent asked this",
      turnCount: 1,
    });
    const entries = await reviewAudits("qa.list_conversations");
    expect(entries).toHaveLength(before + 1);
    expect(entries.at(-1)).toMatchObject({ surface: "ui", outcome: "succeeded" });
  });

  it("returns a conversation's turns in order with final citation states", async () => {
    const op = await signInOperator();
    const t1 = await askTurn(op, "how long do restores take?");
    await askTurn(op, "how long do restores take?", t1.conversationId);
    const res = await getJson(op, `/api/qa/conversations/${encodeURIComponent(t1.conversationId)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      turnCount: number;
      turns: Array<{
        turn: number;
        state: string;
        sentences: Array<{ text: string; citations: Array<Record<string, unknown>> }>;
        sources: { searched: string[] };
      }>;
    };
    expect(body.turnCount).toBe(2);
    expect(body.turns.map((t) => t.turn)).toEqual([1, 2]);
    expect(body.turns[0]).toMatchObject({ state: "answered" });
    expect(body.turns[0]?.sources.searched).toEqual(["docs", "hypervisor"]);
    const cite = body.turns[0]?.sentences[0]?.citations[0];
    expect(cite).toMatchObject({ handle: "S1", source: "docs", level1: "pass" });
    expect(cite?.level3).toBe("supported");
    expect((await reviewAudits("qa.get_conversation")).at(-1)).toMatchObject({
      outcome: "succeeded",
      target: { conversationId: t1.conversationId },
    });
  });

  it("returns an abstention for an early abstain and for a retracted turn, with no sentence text", async () => {
    const op = await signInOperator();
    const early = await askTurn(op, "zebra");
    const earlyBody = (await (
      await getJson(op, `/api/qa/conversations/${encodeURIComponent(early.conversationId)}`)
    ).json()) as { turns: Array<Record<string, unknown>> };
    expect(earlyBody.turns[0]).toMatchObject({
      state: "abstained",
      retracted: false,
      abstain: { reason: "no-hits" },
      sentences: [],
    });

    const t = await askTurn(op, "how long do restores take?");
    const rec = (await h.store.get<AnswerRecord>("answer", t.answerId)) as AnswerRecord;
    expect(rec.sentences.length).toBeGreaterThan(0);
    await h.store.compareAndSet<AnswerRecord>("answer", rec.id, rec.version, {
      ...rec,
      version: rec.version + 1,
      state: "abstained",
      retracted: true,
      abstainReason: "all-citations-failed",
    });
    const res = await getJson(op, `/api/qa/conversations/${encodeURIComponent(t.conversationId)}`);
    const text = await res.text();
    expect(JSON.parse(text).turns[0]).toMatchObject({
      retracted: true,
      abstain: { reason: "all-citations-failed" },
      sentences: [],
    });
    for (const s of rec.sentences) expect(text).not.toContain(s.text);
  });

  it("404 for an unknown or malformed id, audited as refused", async () => {
    const op = await signInOperator();
    const missing = await getJson(
      op,
      "/api/qa/conversations/urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000ee",
    );
    expect(missing.status).toBe(404);
    expect((await getJson(op, "/api/qa/conversations/nope")).status).toBe(404);
    expect((await reviewAudits("qa.get_conversation")).at(-1)).toMatchObject({
      outcome: "refused",
    });
  });

  it("needs a session", async () => {
    expect((await h.app.request("/api/qa/conversations")).status).toBe(401);
    expect((await h.app.request("/api/qa/conversations/x")).status).toBe(401);
  });
});
