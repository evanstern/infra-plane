// US4: a reload loads the conversation from the server and shows its past turns.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QaConversation } from "../app/components/qa-conversation";
import type { AnswerView, ConversationSummary } from "../app/lib/qa-review";
import { resetSession, stopHistory } from "../app/lib/qa-session";
import { ConversationList } from "../app/routes/conversations";
import { DONE_FRAME, wireFrames } from "./qa-wire";

const ID = "urn:infra-plane:conversation:c1";
const op = { kind: "operator" as const, subject: "op-1", issuer: "https://idp.example.internal" };

const answer = (over: Partial<AnswerView>): AnswerView => ({
  answerId: "a1",
  conversationId: ID,
  turn: 1,
  actor: op,
  asked: "2026-12-08T09:00:00Z",
  cutOff: false,
  question: "How long do restores take?",
  state: "answered",
  sources: {
    searched: ["docs", "hypervisor", "wiki"],
    timedOut: ["hypervisor"],
    failed: ["wiki"],
  },
  sentences: [
    {
      index: 0,
      text: "Restores take ten minutes [S1].",
      uncited: false,
      heading: false,
      provenance: null,
      citations: [
        {
          handle: "S1",
          source: "docs",
          title: "Runbook",
          snippet: "Restores take ten minutes.",
          ref: {
            locator: "runbook",
            version: "v1",
            url: "https://docs.example.internal/runbook?v=v1",
          },
          updatedAt: "2026-12-08T09:00:00Z",
          kind: "document",
          level1: "pass",
          level2: "pass",
          level3: "supported",
          level3Reason: null,
        },
      ],
    },
  ],
  retracted: false,
  abstain: null,
  level3: "finished",
  finishedAt: "2026-12-08T09:00:05Z",
  ...over,
});

const conversation = (turns: AnswerView[]) => ({
  conversationId: ID,
  actor: op,
  started: "2026-12-08T09:00:00Z",
  lastTurnAt: "2026-12-08T09:05:00Z",
  turnCount: turns.length,
  firstQuestion: turns[0]?.question ?? "",
  running: false,
  turns,
});

const isHistory = (input: unknown, init?: RequestInit): boolean =>
  (init?.method ?? "GET") === "GET" &&
  String(input).endsWith(`/api/qa/conversations/${encodeURIComponent(ID)}`);

function renderPage() {
  const router = createMemoryRouter(
    [{ path: "/ask/:id", element: <QaConversation conversationId={ID} /> }],
    { initialEntries: [`/ask/${encodeURIComponent(ID)}`] },
  );
  return render(<RouterProvider router={router} />);
}

describe("conversation history", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSession();
  });

  it("loads past turns on arrival with final chip states, and drops the old notice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? Response.json(
              conversation([
                answer({}),
                answer({
                  answerId: "a2",
                  turn: 2,
                  question: "And what about backups?",
                  state: "abstained",
                  sentences: [],
                  retracted: true,
                  abstain: { reason: "all-citations-failed", searched: ["docs"] },
                }),
              ]),
            )
          : new Response("no", { status: 500 }),
      ),
    );
    const { container } = renderPage();
    await waitFor(() => expect(container.querySelectorAll("[data-slot=turn]")).toHaveLength(2));
    expect(screen.queryByText(/History arrives/)).toBeNull();
    const turns = [...container.querySelectorAll("[data-slot=turn]")];
    expect(turns[0]?.textContent).toContain("How long do restores take?");
    expect(turns[0]?.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
      "supported",
    );
    expect(turns[0]?.querySelector("[data-slot=sources-timed-out]")?.textContent).toContain(
      "hypervisor",
    );
    expect(turns[0]?.querySelector("[data-slot=sources-failed]")?.textContent).toContain("wiki");
    expect(turns[0]?.querySelector("[data-slot=sources-searched]")?.textContent).toContain("docs");
    // The retracted turn shows the abstention and no sentence text.
    expect(turns[1]?.querySelector("[data-slot=abstain]")?.textContent).toContain("No answer.");
    expect(turns[1]?.textContent).not.toContain("Restores take ten minutes");
  });

  it("shows the stored reason of a not-verified past citation in its hover card", async () => {
    const stored = answer({});
    const first = stored.sentences[0];
    const cite = first?.citations[0];
    if (!first || !cite) throw new Error("fixture has no citation");
    stored.sentences = [
      {
        ...first,
        citations: [{ ...cite, level3: "not-verified", level3Reason: "missing-chunk" }],
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? Response.json(conversation([stored]))
          : Response.json([], { status: 200 }),
      ),
    );
    const { container } = renderPage();
    await waitFor(() => expect(container.querySelectorAll("[data-slot=turn]")).toHaveLength(1));
    await userEvent.hover(screen.getByRole("button", { name: /S1|Runbook/ }));
    expect(await screen.findByText("Not verified: the source excerpt was not kept")).toBeTruthy();
  });

  it("links a past citation to the original at the cited version through its hover card", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? Response.json(conversation([answer({})]))
          : Response.json([], { status: 200 }),
      ),
    );
    const { container } = renderPage();
    await waitFor(() => expect(container.querySelectorAll("[data-slot=turn]")).toHaveLength(1));
    await userEvent.hover(screen.getByRole("button", { name: /S1|Runbook/ }));
    const link = await screen.findByRole("link", { name: /Open original/ });
    expect(link.getAttribute("href")).toBe("https://docs.example.internal/runbook?v=v1");
    expect(document.body.textContent).toContain("v1");
  });

  it("appends a new streamed turn after the past ones", async () => {
    const sse =
      wireFrames([
        ["turn", { answerId: "a3", conversationId: ID, turn: 2 }],
        ["sources", { searched: ["docs"], timedOut: [], failed: [] }],
        ["done", { answerId: "a3" }],
      ]) + DONE_FRAME;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? Response.json(conversation([answer({})]))
          : new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } }),
      ),
    );
    const { container } = renderPage();
    await waitFor(() => expect(container.querySelectorAll("[data-slot=turn]")).toHaveLength(1));
    await userEvent.type(screen.getByLabelText("Ask a follow-up"), "Next one?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(container.querySelectorAll("[data-slot=turn]")).toHaveLength(2));
    const turns = [...container.querySelectorAll("[data-slot=turn]")];
    expect(turns[0]?.textContent).toContain("How long do restores take?");
    expect(turns[1]?.textContent).toContain("Next one?");
  });

  it("says earlier turns could not load and still allows a follow-up", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ error: { code: "not-found", message: "x" } }, { status: 404 }),
      ),
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/),
    );
    expect(screen.getByLabelText("Ask a follow-up")).toBeTruthy();
  });
});

describe("history polling", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetSession();
  });

  const checking = (): AnswerView => {
    const a = answer({ level3: "running", finishedAt: null });
    const first = a.sentences[0];
    const cite = first?.citations[0];
    if (!first || !cite) throw new Error("fixture has no citation");
    a.sentences = [{ ...first, citations: [{ ...cite, level3: "checking" }] }];
    return a;
  };

  function stubSequence(responses: AnswerView[]) {
    let calls = 0;
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      if (!isHistory(input, init)) return Response.json([], { status: 200 });
      const a = responses[Math.min(calls, responses.length - 1)] ?? answer({});
      calls += 1;
      return Response.json(conversation([a]));
    });
    vi.stubGlobal("fetch", fetchMock);
    return () => fetchMock.mock.calls.filter(([i, n]) => isHistory(i, n)).length;
  }

  const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it("refetches after 3 s while a past turn is not final, and stops once final", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const count = stubSequence([checking(), answer({})]);
    const { container } = renderPage();
    await waitFor(() => expect(count()).toBe(1));
    await waitFor(() =>
      expect(container.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
        "checking",
      ),
    );
    await tick(2900);
    expect(count()).toBe(1);
    await tick(200);
    await waitFor(() => expect(count()).toBe(2));
    await waitFor(() =>
      expect(container.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
        "supported",
      ),
    );
    await tick(10_000);
    expect(count()).toBe(2);
  });

  it("stops polling when stopHistory is called", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const count = stubSequence([checking()]);
    renderPage();
    await waitFor(() => expect(count()).toBe(1));
    act(() => stopHistory(ID));
    await tick(10_000);
    expect(count()).toBe(1);
  });

  it("stops after 40 refetches", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const count = stubSequence([checking()]);
    renderPage();
    await waitFor(() => expect(count()).toBe(1));
    for (let i = 0; i < 45; i++) await tick(3000);
    expect(count()).toBe(41);
  });
});

describe("ConversationList", () => {
  const item = (over: Partial<ConversationSummary>): ConversationSummary => ({
    conversationId: ID,
    actor: op,
    started: "2026-12-08T09:00:00Z",
    lastTurnAt: "2026-12-08T09:05:00Z",
    turnCount: 2,
    firstQuestion: "How long do restores take?",
    running: false,
    ...over,
  });

  it("links each conversation to its page with first question, turn count and last activity", () => {
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <ConversationList
              items={[
                item({}),
                item({
                  conversationId: "urn:c:2",
                  firstQuestion: "Other?",
                  turnCount: 1,
                  actor: { kind: "agent", keyId: "k1" },
                }),
              ]}
              nextCursor={null}
            />
          ),
        },
      ],
      { initialEntries: ["/"] },
    );
    const { container } = render(<RouterProvider router={router} />);
    const rows = container.querySelectorAll("[data-slot=conversation-row]");
    expect(rows).toHaveLength(2);
    const link = screen.getByRole("link", { name: "How long do restores take?" });
    expect(link.getAttribute("href")).toBe(`/ask/${encodeURIComponent(ID)}`);
    expect(rows[0]?.textContent).toContain("2");
    expect(rows[1]?.textContent).toContain("k1");
  });

  it("says so when there are none", () => {
    const router = createMemoryRouter(
      [{ path: "/", element: <ConversationList items={[]} nextCursor={null} /> }],
      { initialEntries: ["/"] },
    );
    const { container } = render(<RouterProvider router={router} />);
    expect(container.querySelector("[data-slot=conversations-empty]")).not.toBeNull();
  });
});
