// Spec 072 T006: capture from a conversation over the UI surface. The drafts come from the fake
// model's scripted replies; the knowledge store and the forge change side are the in-memory fakes.
import type { CaptureDraft, ConfirmationView, ConversationView } from "@infra-plane/contracts";
import { createDemoForgeChange, DEMO_RUNBOOK_PATH } from "@infra-plane/forge-fake";
import { createFakeKnowledgeStore } from "@infra-plane/knowledge-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

const knowledge = createFakeKnowledgeStore();
const forge = createDemoForgeChange();
const fixture = qaFixture();
let h: Harness;
beforeAll(async () => {
  h = await startHarness({
    qa: fixture.qa,
    capture: { knowledgeStore: knowledge, forgeChange: { port: forge, repos: ["example/infra"] } },
  });
});
afterAll(async () => {
  await h.close();
});

const operator = async () => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
type Op = Awaited<ReturnType<typeof operator>>;
const call = (op: Op, method: "GET" | "POST", path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const ask = async (op: Op, question: string, conversationId?: string) => {
  const res = await call(op, "POST", "/api/qa/turns", {
    question,
    ...(conversationId ? { conversationId } : {}),
  });
  const turn = parseSse(await res.text())[0]?.data;
  await settledAnswer(h, turn.answerId);
  return turn as { answerId: string; conversationId: string };
};

/** The model's draft for one kind: the drafting prompt names the record it asks for. */
const script = (match: RegExp, reply: unknown) =>
  fixture.llm.script({ match, deltas: [JSON.stringify(reply)] });
const LESSON = /Write a lesson learned/;
const DECISION = /Write a decision record/;
const RUNBOOK = /Write the new content of one runbook file/;

describe("capture options", () => {
  it("lists the configured kinds and repositories", async () => {
    const op = await operator();
    const res = await call(op, "GET", "/api/qa/capture");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      kinds: ["lesson", "decision", "runbook"],
      repos: ["example/infra"],
    });
  });

  it("offers nothing when nothing is configured", async () => {
    const bare = await startHarness({ qa: qaFixture().qa, capture: {} });
    try {
      const r = await signIn(bare, "operator@example.internal");
      const ctx = await bare.app.request("/__test/web-context", {
        headers: { cookie: `ip_session=${r.cookie}` },
      });
      const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
      const res = await bare.app.request("/api/qa/capture", {
        headers: { cookie: `ip_session=${r.cookie}`, origin: ORIGIN, "x-csrf-token": csrf },
      });
      expect(await res.json()).toEqual({ kinds: [], repos: [] });
    } finally {
      await bare.close();
    }
  });
});

describe("a lesson", () => {
  it("drafts, waits for the confirm, writes once, and Undo deletes it", async () => {
    const op = await operator();
    const turn = await ask(op, "how long do restores take?");
    script(LESSON, {
      title: "Restores take ten minutes",
      body: "Restores take ten minutes [S1].",
      tags: ["restores"],
    });
    const drafted = await call(
      op,
      "POST",
      `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture/draft`,
      { kind: "lesson" },
    );
    expect(drafted.status).toBe(200);
    const draft = (await drafted.json()) as CaptureDraft;
    expect(draft).toMatchObject({ kind: "lesson", title: "Restores take ten minutes" });
    expect(knowledge.records()).toHaveLength(0);

    const edited = { ...draft, title: "Restores take ten minutes per VM" };
    const submitted = await call(
      op,
      "POST",
      `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture`,
      { draft: edited },
    );
    expect(submitted.status).toBe(200);
    const { answerId, confirmation } = (await submitted.json()) as {
      answerId: string;
      confirmation: ConfirmationView;
    };
    expect(answerId).toBe(turn.answerId);
    expect(confirmation).toMatchObject({
      state: "pending",
      operation: "knowledge_capture_lesson",
      reasonRequired: false,
      entry: { type: "lesson", title: "Restores take ten minutes per VM", tags: ["restores"] },
    });
    expect(knowledge.records()).toHaveLength(0);

    const base = `/api/qa/answers/${encodeURIComponent(answerId)}/confirmations/${encodeURIComponent(confirmation.id)}`;
    const confirmed = await call(op, "POST", `${base}/confirm`, {});
    expect(confirmed.status).toBe(200);
    const settled = (await confirmed.json()) as ConfirmationView;
    expect(settled).toMatchObject({ state: "confirmed", canUndo: true });
    expect(settled.link?.href).toMatch(/^urn:infra-plane:lesson:/);
    expect(settled.undoUntil).toBeTruthy();
    expect(knowledge.records()).toHaveLength(1);
    const writes = (await h.audits()).filter((a) => a.tool === "knowledge_capture_lesson");
    expect(writes.at(-1)).toMatchObject({ outcome: "succeeded" });

    const undone = await call(op, "POST", `${base}/undo`);
    expect(((await undone.json()) as ConfirmationView).state).toBe("undone");
    expect(knowledge.records()).toHaveLength(0);
  });

  it("refuses a second submit while one is pending, and a draft that does not validate", async () => {
    const op = await operator();
    const turn = await ask(op, "how long do restores take?");
    const url = `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture`;
    const bad = await call(op, "POST", url, {
      draft: { kind: "lesson", title: "", body: "", tags: [], sources: [] },
    });
    expect(bad.status).toBe(400);
    const draft = { kind: "lesson", title: "One", body: "b", tags: [], sources: [] };
    expect((await call(op, "POST", url, { draft })).status).toBe(200);
    const again = await call(op, "POST", url, { draft });
    expect(again.status).toBe(409);
  });
});

describe("a decision", () => {
  it("drafts the decision fields and confirms them as the entry", async () => {
    const op = await operator();
    const turn = await ask(op, "how long do restores take?");
    script(DECISION, {
      title: "Restore window",
      body: "",
      tags: ["restores"],
      context: "Restores run in the maintenance window.",
      options: ["ten minutes", "twenty minutes"],
      choice: "Plan for ten minutes per VM.",
      reasons: ["The runbook says so [S1]."],
    });
    const url = `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture`;
    const draft = (await (await call(op, "POST", `${url}/draft`, { kind: "decision" })).json()) as {
      kind: string;
      choice: string;
      reasons: string[];
    };
    expect(draft.kind).toBe("decision");
    expect(draft.reasons[0]).toContain("[S1: ");
    const res = await call(op, "POST", url, { draft });
    expect(((await res.json()) as { confirmation: ConfirmationView }).confirmation).toMatchObject({
      operation: "knowledge_capture_decision",
      entry: { type: "decision", choice: "Plan for ten minutes per VM." },
    });
  });
});

describe("a runbook change", () => {
  it("shows the diff, opens a draft pull request on confirm, and offers no Undo", async () => {
    const op = await operator();
    const turn = await ask(op, "how long do restores take?");
    const url = `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture`;
    script(RUNBOOK, {
      title: "Note the restore time",
      body: "Restores take ten minutes.",
      content: "# Backup runbook\n\nRestores take ten minutes per VM.\n",
    });
    const drafted = await call(op, "POST", `${url}/draft`, {
      kind: "runbook",
      repo: "example/infra",
      path: DEMO_RUNBOOK_PATH,
    });
    expect(drafted.status).toBe(200);
    const draft = (await drafted.json()) as CaptureDraft;
    expect(draft).toMatchObject({ kind: "runbook", repo: "example/infra", base: "main" });
    expect((draft as { current: string | null }).current).toContain("Backup runbook");

    const submitted = await call(op, "POST", url, { draft });
    const { answerId, confirmation } = (await submitted.json()) as {
      answerId: string;
      confirmation: ConfirmationView;
    };
    expect(confirmation.diff?.lines.length).toBeGreaterThan(0);
    expect(confirmation.note).toContain("close the pull request");
    expect(forge.pullRequests()).toHaveLength(0);

    const base = `/api/qa/answers/${encodeURIComponent(answerId)}/confirmations/${encodeURIComponent(confirmation.id)}`;
    const settled = (await (
      await call(op, "POST", `${base}/confirm`, {})
    ).json()) as ConfirmationView;
    expect(settled).toMatchObject({ state: "confirmed", canUndo: false });
    expect(settled.link?.href).toMatch(/^https:\/\/.*\/pull\/1$/);
    expect(forge.pullRequests()).toHaveLength(1);
    expect(forge.pullRequests()[0]).toMatchObject({ draft: true, repo: "example/infra" });
  });

  it("refuses a repository outside the list", async () => {
    const op = await operator();
    const turn = await ask(op, "how long do restores take?");
    const res = await call(
      op,
      "POST",
      `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture/draft`,
      { kind: "runbook", repo: "example/other", path: "a.md" },
    );
    expect(res.status).toBe(400);
  });
});

describe("a research item", () => {
  it("opens one for an abstained answer, once, and refuses an answered one", async () => {
    const op = await operator();
    const turn = await ask(op, "zebra migration");
    const open = () =>
      call(op, "POST", `/api/qa/answers/${encodeURIComponent(turn.answerId)}/research`);
    const first = await open();
    expect(first.status).toBe(200);
    const { itemId, href } = (await first.json()) as { itemId: string; href: string };
    expect(itemId).toMatch(/^research\.open:/);
    expect(href).toBe(`/inbox/${encodeURIComponent(itemId)}`);
    expect(((await (await open()).json()) as { itemId: string }).itemId).toBe(itemId);

    const list = (await (await call(op, "GET", "/api/inbox")).json()) as {
      groups?: unknown;
    };
    expect(JSON.stringify(list)).toContain("zebra migration");

    const answered = await ask(op, "how long do restores take?");
    const refused = await call(
      op,
      "POST",
      `/api/qa/answers/${encodeURIComponent(answered.answerId)}/research`,
    );
    expect(refused.status).toBe(400);
  });
});

describe("the conversation view", () => {
  it("carries the settled confirmation with its entry", async () => {
    const op = await operator();
    const turn = await ask(op, "how long do restores take?");
    await call(
      op,
      "POST",
      `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}/capture`,
      { draft: { kind: "lesson", title: "T", body: "b", tags: [], sources: [] } },
    );
    const view = (await (
      await call(op, "GET", `/api/qa/conversations/${encodeURIComponent(turn.conversationId)}`)
    ).json()) as ConversationView;
    expect(view.turns[0]?.confirmation?.entry?.title).toBe("T");
  });
});
