// MCP tool ask_question (TASK-13 T034).
import type { AuditEntry } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { qaFixture, settledAnswer } from "./qa-support.js";

let h: Harness;
let secretA: string;
let secretB: string;
const fixture = qaFixture({}, { maxTurns: 2 });
beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
  const r = await signIn(h, "operator@example.internal");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const mint = async (name: string) =>
    (
      (await (
        await h.app.request("/api/agent-keys", {
          method: "POST",
          headers: {
            cookie: `ip_session=${r.cookie}`,
            origin: ORIGIN,
            "x-csrf-token": csrf,
            "content-type": "application/json",
          },
          body: JSON.stringify({ name }),
        })
      ).json()) as { secret: string }
    ).secret;
  secretA = await mint("agent-a");
  secretB = await mint("agent-b");
});
afterAll(async () => {
  await h.close();
});

let rpcId = 0;
const ask = async (secret: string, args: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "tools/call",
      params: { name: "ask_question", arguments: args },
    }),
  });
  const out = (await res.json()) as {
    result?: {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content: { text?: string }[];
    };
  };
  return {
    isError: out.result?.isError === true,
    // biome-ignore lint/suspicious/noExplicitAny: test reader
    data: (out.result?.structuredContent ?? {}) as any,
    text: out.result?.content?.[0]?.text ?? "",
  };
};
const audits = async (): Promise<AuditEntry[]> =>
  (await h.audits()).filter((a) => a.tool === "ask_question");

describe("ask_question", () => {
  it("returns the answer with markers, citations, ids and sources; level 3 is checking", async () => {
    const r = await ask(secretA, { question: "how long do restores take?" });
    expect(r.isError).toBe(false);
    expect(r.data.state).toBe("answered");
    expect(r.data.answer).toBe(
      'Restores take ten minutes [S1]. The runbook says "ten minutes to complete" [S1].',
    );
    expect(r.data.citations).toHaveLength(1);
    expect(r.data.citations[0]).toMatchObject({
      handle: "S1",
      source: "docs",
      level1: "pass",
      level3: "checking",
    });
    expect(r.data.sources).toEqual({ searched: ["docs", "hypervisor"], timedOut: [], failed: [] });
    expect(r.data.abstain).toBeNull();
    expect(r.data.turn).toBe(1);
    // The judge finishes in the background.
    const rec = await settledAnswer(h, r.data.answerId);
    expect(rec.level3).toBe("finished");
    expect(rec.sentences.flatMap((s) => s.citations.map((c) => c.level3))).toEqual([
      "supported",
      "supported",
    ]);
  });

  it("audits intent and outcome with the question text and the answer id", async () => {
    const before = (await audits()).length;
    const r = await ask(secretA, { question: "how long do restores take, exactly?" });
    const mine = (await audits()).slice(before);
    expect(mine.map((a) => a.outcome)).toEqual(["allowed", "succeeded"]);
    expect(mine[0]?.args).toMatchObject({ question: "how long do restores take, exactly?" });
    expect(mine[1]).toMatchObject({
      surface: "mcp",
      target: { answerId: r.data.answerId, conversationId: r.data.conversationId },
    });
    await settledAnswer(h, r.data.answerId);
  });

  it("abstains in the result when nothing is found", async () => {
    const r = await ask(secretA, { question: "zebra migration" });
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({
      state: "abstained",
      answer: null,
      citations: [],
      abstain: { reason: "no-hits", retract: false, searched: ["docs", "hypervisor"] },
    });
  });

  it("returns a late abstention as a retraction: no answer text, sentences or citations", async () => {
    fixture.llm.script({ match: "zqretract", deltas: ["Pigs fly [S9]."] });
    const r = await ask(secretA, { question: "restores zqretract" });
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({
      state: "abstained",
      answer: null,
      sentences: [],
      citations: [],
      abstain: {
        reason: "all-citations-failed",
        retract: true,
        searched: ["docs", "hypervisor"],
      },
      sources: { searched: ["docs", "hypervisor"], timedOut: [], failed: [] },
    });
    const rec = await settledAnswer(h, r.data.answerId);
    expect(rec).toMatchObject({ abstainReason: "all-citations-failed", retracted: true });
  });

  it("abstains as uncited, retracted, when the model cites nothing", async () => {
    fixture.llm.script({ match: "zquncited", deltas: ["Restores are quick."] });
    const r = await ask(secretA, { question: "restores zquncited" });
    expect(r.data).toMatchObject({
      state: "abstained",
      answer: null,
      abstain: { reason: "uncited", retract: true },
      sentences: [],
      citations: [],
    });
  });

  it("abstains with sources-down and names every source as failed; no model call", async () => {
    const before = fixture.llm.calls.length;
    fixture.docs.setDown(true);
    fixture.live.setDown(true);
    try {
      const r = await ask(secretA, { question: "how long do restores take?" });
      expect(r.data).toMatchObject({
        state: "abstained",
        answer: null,
        abstain: { reason: "sources-down", retract: false, searched: ["docs", "hypervisor"] },
        sources: { searched: ["docs", "hypervisor"], timedOut: [], failed: ["docs", "hypervisor"] },
      });
      expect(fixture.llm.calls.length).toBe(before);
    } finally {
      fixture.docs.setDown(false);
      fixture.live.setDown(false);
    }
  });

  it("answers from the source that responded and names the one that timed out", async () => {
    fixture.live.setSlow(true);
    try {
      const r = await ask(secretA, { question: "how long do restores take?" });
      expect(r.data).toMatchObject({
        state: "answered",
        abstain: null,
        sources: { searched: ["docs", "hypervisor"], timedOut: ["hypervisor"], failed: [] },
      });
      expect(r.data.citations[0]).toMatchObject({ source: "docs" });
      await settledAnswer(h, r.data.answerId);
    } finally {
      fixture.live.setSlow(false);
    }
  });

  it("continues a conversation; another key and the turn limit are refused and audited", async () => {
    const t1 = await ask(secretB, { question: "how long do restores take?" });
    const conversationId = t1.data.conversationId as string;
    await settledAnswer(h, t1.data.answerId);

    const other = await ask(secretA, { question: "restores?", conversationId });
    expect(other.isError).toBe(true);
    expect(other.text).toContain("forbidden");

    const t2 = await ask(secretB, { question: "restores again", conversationId });
    expect(t2.data.turn).toBe(2);
    await settledAnswer(h, t2.data.answerId);

    const limit = await ask(secretB, { question: "restores third", conversationId });
    expect(limit.isError).toBe(true);
    expect(limit.text).toContain("turn_limit");

    const refusals = (await audits()).filter((a) => a.outcome === "refused");
    expect(refusals.map((a) => a.reason)).toEqual([
      expect.stringContaining("another actor"),
      expect.stringContaining("limit"),
    ]);
    expect(refusals[0]?.args).toMatchObject({ question: "restores?" });
  });

  it("refuses an empty question and a missing key", async () => {
    const r = await ask(secretA, { question: " " });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("bad_input");
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
  });
});
