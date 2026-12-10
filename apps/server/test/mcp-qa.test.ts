// MCP tool ask_question (TASK-13 T034).
import type { AuditEntry } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

let h: Harness;
let secretA: string;
let secretB: string;
let opCookie: string;
let opCsrf: string;
const fixture = qaFixture({}, { maxTurns: 2 });
// Chunk text longer than the 300-character citation snippet: every citation in this file is cut.
fixture.docs.bumpVersion(
  "runbook",
  `Restores take ten minutes to complete. ${"Padding words fill the chunk. ".repeat(40)}`,
);
beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
  const r = await signIn(h, "operator@example.internal");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  opCookie = r.cookie ?? "";
  opCsrf = csrf;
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
const call = async (secret: string, name: string, args: unknown) => {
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
      params: { name, arguments: args },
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
const ask = (secret: string, args: unknown) => call(secret, "ask_question", args);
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
    expect(r.data.cutOff).toBe(false);
    // The judge finishes in the background.
    const rec = await settledAnswer(h, r.data.answerId);
    expect(rec.level3).toBe("finished");
    expect(rec.sentences.flatMap((s) => s.citations.map((c) => c.level3))).toEqual([
      "supported",
      "supported",
    ]);
  });

  it("returns cutOff true when the model stops at the length limit, and get_answer agrees", async () => {
    fixture.llm.script({
      match: "truncated",
      deltas: ["Restores take ten minutes ", "[S1]."],
      stopReason: "length",
    });
    const r = await ask(secretA, { question: "how long do restores take, truncated?" });
    expect(r.isError).toBe(false);
    expect(r.data.cutOff).toBe(true);
    await settledAnswer(h, r.data.answerId);
    const g = await call(secretA, "get_answer", { answerId: r.data.answerId });
    expect(g.data.cutOff).toBe(true);
  });

  it("returns level3Reason: null while checking, and the stored reason from get_answer", async () => {
    fixture.llm.script({ match: "zqreason", deltas: ["Reasons exist here [S1]."] });
    fixture.llm.script({ match: "Reasons exist here", deltas: ["maybe"] }, "judge");
    const r = await ask(secretA, { question: "restores zqreason" });
    expect(r.isError).toBe(false);
    expect(r.data.citations[0]).toMatchObject({ level3: "checking", level3Reason: null });
    await settledAnswer(h, r.data.answerId);
    const g = await call(secretA, "get_answer", { answerId: r.data.answerId });
    expect(g.data.sentences[0].citations[0]).toMatchObject({
      level3: "not-verified",
      level3Reason: "parse",
    });
  });

  it("carries the heading flag on the sentences, in ask_question and get_answer (spec 016)", async () => {
    fixture.llm.script({
      match: "zqheading",
      deltas: ["## Restores\nRestores take ten minutes [S1]."],
    });
    const r = await ask(secretA, { question: "restores zqheading" });
    expect(r.isError).toBe(false);
    expect(r.data.sentences).toMatchObject([
      { text: "Restores", uncited: false, heading: true },
      { uncited: false, heading: false },
    ]);
    await settledAnswer(h, r.data.answerId);
    const g = await call(secretA, "get_answer", { answerId: r.data.answerId });
    expect(g.data.sentences.map((s: { heading: boolean }) => s.heading)).toEqual([true, false]);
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

describe("review tools", () => {
  const auditsOf = async (tool: string): Promise<AuditEntry[]> =>
    (await h.audits()).filter((a) => a.tool === tool);
  const askSettled = async (secret: string, args: unknown) => {
    const r = await ask(secret, args);
    await settledAnswer(h, r.data.answerId);
    return r;
  };

  it("get_answer returns the stored answer with its final level-3 results; audited with its target", async () => {
    const t = await askSettled(secretA, { question: "how long do restores take?" });
    const before = (await auditsOf("get_answer")).length;
    const r = await call(secretA, "get_answer", { answerId: t.data.answerId });
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({
      answerId: t.data.answerId,
      state: "answered",
      level3: "finished",
    });
    expect(r.data.sentences[0].citations[0]).toMatchObject({ handle: "S1", level3: "supported" });
    const mine = (await auditsOf("get_answer")).slice(before);
    expect(mine.map((a) => a.outcome)).toEqual(["allowed", "succeeded"]);
    expect(mine[1]).toMatchObject({ surface: "mcp", target: { answerId: t.data.answerId } });
  });

  it("get_answer refuses another key's answer and an unknown id, audited as refused", async () => {
    const t = await askSettled(secretA, { question: "how long do restores take?" });
    const other = await call(secretB, "get_answer", { answerId: t.data.answerId });
    expect(other.isError).toBe(true);
    expect(other.text).toContain("forbidden");
    const missing = await call(secretA, "get_answer", { answerId: "nope" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("not_found");
    expect((await auditsOf("get_answer")).at(-1)).toMatchObject({ outcome: "refused" });
  });

  it("get_answer shows a retracted turn as an abstention with no sentence text", async () => {
    fixture.llm.script({ match: "zqreview", deltas: ["Pigs fly [S9]."] });
    const t = await askSettled(secretA, { question: "restores zqreview" });
    const r = await call(secretA, "get_answer", { answerId: t.data.answerId });
    expect(r.data).toMatchObject({
      state: "abstained",
      retracted: true,
      sentences: [],
      abstain: { reason: "all-citations-failed" },
    });
    expect(r.text).not.toContain("Pigs fly");
  });

  it("list_conversations lists only the calling key's conversations", async () => {
    const a = await askSettled(secretA, { question: "how long do restores take?" });
    const b = await askSettled(secretB, { question: "how long do restores take?" });
    const ra = await call(secretA, "list_conversations", {});
    const idsA = (ra.data.items as Array<{ conversationId: string }>).map((i) => i.conversationId);
    expect(idsA).toContain(a.data.conversationId);
    expect(idsA).not.toContain(b.data.conversationId);
    const rb = await call(secretB, "list_conversations", {});
    const idsB = (rb.data.items as Array<{ conversationId: string }>).map((i) => i.conversationId);
    expect(idsB).toContain(b.data.conversationId);
    expect(idsB).not.toContain(a.data.conversationId);
    expect(ra.data.items[0]).toMatchObject({ turnCount: expect.any(Number) });
    expect(ra.data).toHaveProperty("nextCursor");
  });

  it("get_conversation returns every turn in order, and refuses another key's conversation", async () => {
    const t1 = await askSettled(secretA, { question: "how long do restores take?" });
    const conversationId = t1.data.conversationId as string;
    await askSettled(secretA, { question: "how long do restores take, again?", conversationId });
    const r = await call(secretA, "get_conversation", { conversationId });
    expect(r.isError).toBe(false);
    expect(r.data.turns.map((t: { turn: number }) => t.turn)).toEqual([1, 2]);
    expect(r.data.turns[0].sources.searched).toEqual(["docs", "hypervisor"]);
    const other = await call(secretB, "get_conversation", { conversationId });
    expect(other.isError).toBe(true);
    expect(other.text).toContain("forbidden");
    const entries = await auditsOf("get_conversation");
    expect(entries.at(-1)).toMatchObject({ outcome: "refused", target: { conversationId } });
  });

  it("registers the three tools as read-only", async () => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${secretA}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/list", params: {} }),
    });
    const out = (await res.json()) as {
      result: { tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }> };
    };
    for (const name of ["get_answer", "list_conversations", "get_conversation"]) {
      expect(out.result.tools.find((t) => t.name === name)?.annotations?.readOnlyHint).toBe(true);
    }
  });
});

describe("citation parity with the SSE stream", () => {
  const sseCitations = async (question: string) => {
    const res = await h.app.request("/api/qa/turns", {
      method: "POST",
      headers: {
        cookie: `ip_session=${opCookie}`,
        origin: ORIGIN,
        "x-csrf-token": opCsrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({ question }),
    });
    const events = parseSse(await res.text());
    const answerId = events[0]?.data.answerId as string;
    await settledAnswer(h, answerId);
    const seen = new Set<string>();
    const out: Array<Record<string, unknown>> = [];
    for (const e of events.filter((x) => x.event === "sentence")) {
      for (const c of e.data.citations as Array<{ handle: string }>) {
        if (seen.has(c.handle)) continue;
        seen.add(c.handle);
        out.push(c);
      }
    }
    return out;
  };

  it("MCP citations equal the SSE CitationViews for the same turn, snippet cut at the view limit", async () => {
    const mcp = await ask(secretA, { question: "how long do restores take?" });
    await settledAnswer(h, mcp.data.answerId);
    const sse = await sseCitations("how long do restores take?");
    expect(sse.length).toBeGreaterThan(0);
    expect(mcp.data.citations).toEqual(sse);
    // The view's limit applies to both: the chunk is longer than 300 characters.
    expect(String(sse[0]?.snippet)).toHaveLength(300);
  });
});

describe("get_answer_freshness", () => {
  const fresh = async (secret: string, args: unknown) => call(secret, "get_answer_freshness", args);
  const freshAudits = async (): Promise<AuditEntry[]> =>
    (await h.audits()).filter((a) => a.tool === "get_answer_freshness");

  it("is fresh for the agent's own answer, then stale after a version bump; audited with its target", async () => {
    const t = await ask(secretA, { question: "how long do restores take?" });
    await settledAnswer(h, t.data.answerId);
    const before = (await freshAudits()).length;
    const r = await fresh(secretA, { answerId: t.data.answerId });
    expect(r.isError).toBe(false);
    expect(r.data.items).toEqual([
      {
        handle: "S1",
        source: "docs",
        state: "fresh",
        cited: expect.any(String),
        current: { known: true, version: expect.any(String) },
        versionBasis: "exact",
      },
    ]);
    fixture.docs.bumpVersion("runbook");
    const stale = await fresh(secretA, { answerId: t.data.answerId });
    expect(stale.data.items[0]).toMatchObject({ state: "stale", current: { known: true } });
    expect(stale.data.items[0].cited).not.toBe(stale.data.items[0].current.version);
    const mine = (await freshAudits()).slice(before);
    expect(mine.map((a) => a.outcome)).toEqual(["allowed", "succeeded", "allowed", "succeeded"]);
    expect(mine[1]).toMatchObject({ surface: "mcp", target: { answerId: t.data.answerId } });
  });

  it("refuses another key's answer (audited) and an unknown id", async () => {
    const t = await ask(secretA, { question: "how long do restores take?" });
    await settledAnswer(h, t.data.answerId);
    const other = await fresh(secretB, { answerId: t.data.answerId });
    expect(other.isError).toBe(true);
    expect(other.text).toContain("forbidden");
    expect((await freshAudits()).at(-1)).toMatchObject({ outcome: "refused" });
    const missing = await fresh(secretA, { answerId: "nope" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("not_found");
  });
});
