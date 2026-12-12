import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  QaConversation,
  refusalText,
  SentenceText,
  TurnView,
} from "../app/components/qa-conversation";
import { ApiError } from "../app/lib/api";
import * as freshness from "../app/lib/qa-freshness";
import { type AnswerView, turnFromAnswer } from "../app/lib/qa-review";
import { resetSession } from "../app/lib/qa-session";
import type { CitationView, SentenceView } from "../app/lib/qa-turn";
import { applyEvent, newTurn } from "./qa-turn-fixture";
import { DONE_FRAME, wireFrames } from "./qa-wire";

vi.mock("../app/lib/qa-freshness", async (orig) => {
  const actual = await orig<typeof import("../app/lib/qa-freshness")>();
  return { ...actual, loadFreshness: vi.fn(actual.loadFreshness) };
});

const cite = (handle: string, level3: CitationView["level3"]): CitationView => ({
  handle,
  source: "demo",
  title: "Runbook",
  snippet: "Restart with vm.reboot.",
  ref: { locator: "runbook-7", version: "2026-12-08T09:00:00Z", url: null },
  updatedAt: "2026-12-08T09:00:00Z",
  kind: "live",
  level1: "pass",
  level2: "pass",
  level3,
  level3Reason: null,
});

describe("SentenceText", () => {
  it("shows the provenance mark after the chips, with a text label", () => {
    const s: SentenceView = {
      index: 0,
      text: "The VM runs on node-a [S1].",
      citations: [cite("S1", "supported")],
      uncited: false,
      heading: false,
      provenance: "observed",
    };
    const { container } = render(<SentenceText sentence={s} />);
    const chip = container.querySelector("[data-slot=citation-chip]");
    const mark = container.querySelector("[data-slot=provenance-mark]");
    expect(mark?.getAttribute("data-state")).toBe("observed");
    expect(
      chip && mark && chip.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("observed (provenance)", { selector: ".sr-only" })).toBeTruthy();
  });

  it("shows no provenance mark for a heading or a null provenance", () => {
    const base: SentenceView = {
      index: 0,
      text: "Restart steps",
      citations: [],
      uncited: false,
      heading: true,
      provenance: null,
    };
    const { container, rerender } = render(<SentenceText sentence={base} />);
    expect(container.querySelector("[data-slot=provenance-mark]")).toBeNull();
    rerender(<SentenceText sentence={{ ...base, heading: false, uncited: true }} />);
    expect(container.querySelector("[data-slot=provenance-mark]")).toBeNull();
    expect(container.querySelector("[data-slot=status-badge][data-state=uncited]")).not.toBeNull();
  });

  it("opens both excerpts from the sources-disagree mark, live first", async () => {
    const doc = { ...cite("S1", "supported"), kind: "document" as const, snippet: "Port is 8080." };
    const liveC = { ...cite("S2", "supported"), snippet: "Port is 9090." };
    const s: SentenceView = {
      index: 0,
      text: "The runbook says 8080 but the live state says 9090.",
      citations: [doc, liveC],
      uncited: false,
      heading: false,
      provenance: "observed",
      disagreement: { a: "S1", b: "S2", live: "S2" },
    };
    render(<SentenceText sentence={s} />);
    await userEvent.click(screen.getByRole("button", { name: /sources disagree/ }));
    await waitFor(() => expect(screen.getByText("Port is 9090.")).toBeTruthy());
    const sides = screen.getAllByRole("region");
    expect(sides[0]?.textContent).toContain("Live state, followed");
    expect(sides[0]?.textContent).toContain("Port is 9090.");
    expect(sides[1]?.textContent).toContain("Port is 8080.");
  });

  it("replaces each marker with a chip carrying a text label", () => {
    const s: SentenceView = {
      index: 0,
      text: "Reboot the VM [S1] then wait [S2].",
      citations: [cite("S1", "checking"), cite("S2", "unsupported")],
      uncited: false,
      heading: false,
      provenance: null,
    };
    const { container } = render(<SentenceText sentence={s} />);
    const chips = container.querySelectorAll("[data-slot=citation-chip]");
    expect([...chips].map((c) => c.getAttribute("data-state"))).toEqual([
      "checking",
      "unsupported",
    ]);
    expect(container.textContent).not.toContain("[S1]");
    expect(screen.getByText("unsupported", { selector: ".sr-only" })).toBeTruthy();
  });

  it("flags an uncited sentence with a labelled marker, not colour alone", () => {
    const s: SentenceView = {
      index: 0,
      text: "It just works.",
      citations: [],
      uncited: true,
      heading: false,
      provenance: null,
    };
    render(<SentenceText sentence={s} />);
    expect(screen.getByText("uncited")).toBeTruthy();
  });

  it("renders a heading as a section label with no uncited badge", () => {
    const s: SentenceView = {
      index: 0,
      text: "Restart steps",
      citations: [],
      uncited: false,
      heading: true,
      provenance: null,
    };
    const { container } = render(<SentenceText sentence={s} />);
    const label = container.querySelector("[data-slot=section-label]");
    expect(label?.textContent).toContain("Restart steps");
    expect(screen.queryByText("uncited")).toBeNull();
  });

  it("renders bold and code beside a chip", () => {
    const s: SentenceView = {
      index: 0,
      text: "Run **now** `vm.reboot` [S1].",
      citations: [cite("S1", "checking")],
      uncited: false,
      heading: false,
      provenance: null,
    };
    const { container } = render(<SentenceText sentence={s} />);
    expect(container.querySelector("strong")?.textContent).toBe("now");
    expect(container.querySelector("code")?.textContent).toBe("vm.reboot");
    expect(container.querySelectorAll("[data-slot=citation-chip]").length).toBe(1);
    expect(container.textContent).not.toContain("**");
  });

  it("renders a list item without its raw marker", () => {
    const s: SentenceView = {
      index: 0,
      text: "- Stop the VM [S1].",
      citations: [cite("S1", "checking")],
      uncited: false,
      heading: false,
      provenance: null,
    };
    const { container } = render(<SentenceText sentence={s} />);
    const item = container.querySelector("[data-slot=list-item]");
    expect(item).toBeTruthy();
    expect(item?.textContent).toContain("Stop the VM");
    expect(item?.textContent?.trimStart().startsWith("- ")).toBe(false);
    expect(container.textContent).not.toContain("- Stop");
  });

  it("keeps the number of a numbered list item", () => {
    const s: SentenceView = {
      index: 0,
      text: "2. Wait.",
      citations: [],
      uncited: true,
      heading: false,
      provenance: null,
    };
    const { container } = render(<SentenceText sentence={s} />);
    const item = container.querySelector("[data-slot=list-item]");
    expect(item?.textContent).toContain("2.");
    expect(item?.textContent).toContain("Wait.");
  });
});

describe("TurnView steps line", () => {
  const step = (callId: string, operation: string, state: "succeeded" | "running" = "succeeded") =>
    ({
      callId,
      operation,
      arguments: { vm: "vm-example-01" },
      state,
      durationMs: state === "running" ? null : 20,
      summary: state === "running" ? null : "done",
      handle: null,
    }) as const;
  const sentence = {
    index: 0,
    text: "A [S1].",
    citations: [cite("S1", "supported")],
    uncited: false,
    heading: false,
    provenance: null,
  };

  it("shows a folded steps line above the answer text, and the rows once opened", async () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, { type: "tool", data: step("c1", "list_vms") });
    t = applyEvent(t, { type: "tool", data: step("c2", "get_vm") });
    t = applyEvent(t, { type: "sentence", data: sentence });
    const { container } = render(<TurnView turn={t} />);
    const button = screen.getByRole("button", { name: /2 tool calls/ });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("[data-slot=tool-row]")).toBeNull();
    const steps = container.querySelector("[data-slot=steps]");
    const text = container.querySelector("[data-slot=sentence]");
    expect(
      steps && text && steps.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(button);
    expect(container.querySelectorAll("[data-slot=tool-row]")).toHaveLength(2);
  });

  it("shows a running call while the turn streams, then the settled one in its place", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, { type: "tool", data: step("c1", "get_vm", "running") });
    const live = render(<TurnView turn={t} />);
    expect(screen.getByRole("button").textContent).toContain("1 running");
    live.unmount();
    t = applyEvent(t, { type: "tool", data: step("c1", "get_vm") });
    render(<TurnView turn={t} />);
    expect(screen.getByRole("button", { name: /^1 tool call$/ })).toBeTruthy();
  });

  it("shows no steps line for a turn without tool calls", () => {
    const { container } = render(<TurnView turn={newTurn("k", "Q?")} />);
    expect(container.querySelector("[data-slot=steps]")).toBeNull();
  });
});

describe("turnFromAnswer tool calls", () => {
  it("carries a reloaded answer's tool calls into the turn, and none when it has none", () => {
    const base = {
      answerId: "a1",
      conversationId: "c1",
      turn: 1,
      actor: { kind: "operator" },
      asked: "2026-12-10T10:00:00.000Z",
      question: "Q?",
      state: "done",
      sources: { searched: [], timedOut: [], failed: [] },
      sentences: [],
      retracted: false,
      abstain: null,
      level3: "finished",
      finishedAt: "2026-12-10T10:00:05.000Z",
      cutOff: false,
    } as unknown as AnswerView;
    const calls = [
      {
        callId: "c1",
        operation: "get_vm",
        arguments: {},
        state: "failed" as const,
        durationMs: 5,
        summary: "unreachable",
        handle: null,
      },
    ];
    expect(turnFromAnswer({ ...base, toolCalls: calls }).toolCalls).toEqual(calls);
    expect("toolCalls" in turnFromAnswer(base)).toBe(false);
    render(<TurnView turn={turnFromAnswer({ ...base, toolCalls: calls })} />);
    expect(screen.getByRole("button", { name: /1 tool call$/ })).toBeTruthy();
  });
});

describe("TurnView", () => {
  it("shows the cut-off notice under a cut-off answer, and not otherwise", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "sentence",
      data: {
        index: 0,
        text: "A [S1].",
        citations: [cite("S1", "checking")],
        uncited: false,
        heading: false,
        provenance: null,
      },
    });
    const plain = render(
      <TurnView turn={applyEvent(t, { type: "done", data: { answerId: "a", cutOff: false } })} />,
    );
    expect(plain.container.querySelector("[data-slot=cut-off]")).toBeNull();
    plain.unmount();
    const cut = render(
      <TurnView turn={applyEvent(t, { type: "done", data: { answerId: "a", cutOff: true } })} />,
    );
    expect(cut.container.querySelector("[data-slot=cut-off]")?.textContent).toBe(
      "This answer was cut off at the length limit. Ask a follow-up to continue.",
    );
  });

  it("shows the abstention and the retraction of a late abstain", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "sentence",
      data: {
        index: 0,
        text: "A [S1].",
        citations: [cite("S1", "checking")],
        uncited: false,
        heading: false,
        provenance: null,
      },
    });
    t = applyEvent(t, {
      type: "abstain",
      data: { reason: "all-citations-failed", searched: ["demo"], retract: true },
    });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=citation-chip]")).toBeNull();
    expect(container.querySelector("[data-slot=retracted]")?.textContent).toContain("1 sentence");
    expect(container.querySelector("[data-slot=abstain]")).not.toBeNull();
    expect(screen.getByText(/Sources searched: demo/)).toBeTruthy();
  });

  it("names an early abstention and the searched, timed-out and failed sources apart", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "sources",
      data: {
        searched: ["docs", "hypervisor", "wiki"],
        timedOut: ["wiki"],
        failed: ["hypervisor"],
      },
    });
    t = applyEvent(t, {
      type: "abstain",
      data: { reason: "no-hits", searched: ["docs", "hypervisor", "wiki"], retract: false },
    });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=abstain]")?.textContent).toContain(
      "No source supports an answer",
    );
    expect(container.querySelector("[data-slot=retracted]")).toBeNull();
    expect(container.querySelector("[data-slot=sources-searched]")?.textContent).toBe(
      "Sources searched: docs, hypervisor, wiki",
    );
    expect(container.querySelector("[data-slot=sources-timed-out]")?.textContent).toBe(
      "Did not respond in time: wiki",
    );
    expect(container.querySelector("[data-slot=sources-failed]")?.textContent).toBe(
      "Could not be reached: hypervisor",
    );
  });

  it("words each abstain reason and uses no destructive colour for it", () => {
    const reasons = {
      "no-hits": /No source supports/,
      "no-support": /do not support an answer/,
      "all-citations-failed": /citation.*failed/,
      uncited: /without citing/,
      "sources-down": /No source could be reached/,
    } as const;
    for (const [reason, pattern] of Object.entries(reasons)) {
      let t = newTurn("k", "Q?");
      t = applyEvent(t, {
        type: "abstain",
        data: { reason: reason as keyof typeof reasons, searched: ["docs"], retract: false },
      });
      const { container, unmount } = render(<TurnView turn={t} />);
      const el = container.querySelector("[data-slot=abstain]");
      expect(el?.textContent).toMatch(pattern);
      expect(el?.className).not.toContain("destructive");
      unmount();
    }
  });

  it("omits the timed-out and failed lines when every source answered", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "sources",
      data: { searched: ["docs"], timedOut: [], failed: [] },
    });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=sources-searched]")).not.toBeNull();
    expect(container.querySelector("[data-slot=sources-timed-out]")).toBeNull();
    expect(container.querySelector("[data-slot=sources-failed]")).toBeNull();
  });

  it("keeps the sources of a partial answer visible next to its sentences", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "sources",
      data: { searched: ["docs", "wiki"], timedOut: ["wiki"], failed: [] },
    });
    t = applyEvent(t, {
      type: "sentence",
      data: {
        index: 0,
        text: "A [S1].",
        citations: [cite("S1", "checking")],
        uncited: false,
        heading: false,
        provenance: null,
      },
    });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=citation-chip]")).not.toBeNull();
    expect(container.querySelector("[data-slot=abstain]")).toBeNull();
    expect(container.querySelector("[data-slot=sources-timed-out]")?.textContent).toContain("wiki");
  });

  it("updates a chip from checking to supported without remounting", () => {
    let t = applyEvent(newTurn("k", "Q?"), {
      type: "sentence",
      data: {
        index: 0,
        text: "A [S1].",
        citations: [cite("S1", "checking")],
        uncited: false,
        heading: false,
        provenance: null,
      },
    });
    const { container, rerender } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
      "checking",
    );
    t = applyEvent(t, {
      type: "verdict",
      data: { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null },
    });
    rerender(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
      "supported",
    );
  });
});

describe("refusalText", () => {
  it("words the two 409 refusals", () => {
    expect(refusalText(new ApiError("x", 409, "turn-limit")).text).toMatch(/turn limit/);
    expect(refusalText(new ApiError("x", 409, "turn-limit")).newConversation).toBe(true);
    expect(refusalText(new ApiError("x", 409, "turn-running")).text).toMatch(/still running/);
  });
});

/** The stored conversation a reload fetches; here with no earlier turns. */
const emptyHistory = (): Response =>
  Response.json({
    conversationId: "urn:c:1",
    actor: { kind: "operator", subject: "op" },
    started: "2026-12-08T09:00:00Z",
    lastTurnAt: "2026-12-08T09:00:00Z",
    turnCount: 0,
    firstQuestion: "",
    running: false,
    turns: [],
  });
const isHistory = (input: unknown, init?: RequestInit): boolean =>
  (init?.method ?? "GET") === "GET" && String(input).includes("/api/qa/conversations/");

function sse(parts: [string, unknown][]): Response {
  const body = wireFrames(parts) + DONE_FRAME;
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("QaConversation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSession();
  });

  function renderAt(id: string | null) {
    const router = createMemoryRouter(
      [
        { path: "/ask", element: <QaConversation conversationId={null} /> },
        { path: "/ask/:id", element: <QaConversation conversationId="urn:c:1" /> },
      ],
      { initialEntries: [id ? `/ask/${id}` : "/ask"] },
    );
    return render(<RouterProvider router={router} />);
  }

  it("shows the turn-limit refusal with a link to a new conversation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? emptyHistory()
          : Response.json({ error: { code: "turn-limit", message: "limit" } }, { status: 409 }),
      ),
    );
    renderAt("urn:c:1");
    await userEvent.type(screen.getByLabelText("Ask a follow-up"), "More?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByText(/turn limit/)).toBeTruthy());
    expect(screen.getAllByRole("link", { name: "New conversation" }).length).toBeGreaterThan(0);
  });

  it("shows the running-turn refusal and keeps the typed question", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? emptyHistory()
          : Response.json({ error: { code: "turn-running", message: "running" } }, { status: 409 }),
      ),
    );
    renderAt("urn:c:1");
    await userEvent.type(screen.getByLabelText("Ask a follow-up"), "More?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByText(/still running/)).toBeTruthy());
    expect((screen.getByLabelText("Ask a follow-up") as HTMLTextAreaElement).value).toBe("More?");
  });

  it("streams a follow-up into the conversation and settles its chip", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? emptyHistory()
          : sse([
              ["turn", { answerId: "a1", conversationId: "urn:c:1", turn: 2 }],
              ["sources", { searched: ["demo"], timedOut: [], failed: [] }],
              [
                "sentence",
                {
                  index: 0,
                  text: "Reboot it [S1].",
                  citations: [cite("S1", "checking")],
                  uncited: false,
                  heading: false,
                  provenance: null,
                },
              ],
              ["verdict", { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null }],
              ["done", { answerId: "a1", cutOff: false }],
            ]),
      ),
    );
    const { container } = renderAt("urn:c:1");
    expect(screen.queryByText(/History arrives with conversation review/)).toBeNull();
    await userEvent.type(screen.getByLabelText("Ask a follow-up"), "How?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() =>
      expect(container.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
        "supported",
      ),
    );
    expect(container.querySelector("[data-slot=turn]")?.getAttribute("data-status")).toBe("done");
  });

  it("moves the address to the conversation once claimed, with no second request (TASK-36)", async () => {
    const post = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        if (isHistory(input, init)) return emptyHistory();
        if (String(input).endsWith("/api/engines"))
          return Response.json({ engines: [], adapters: 0 });
        // The Capture menu reads what the deployment captures (spec 072); not the turn's request.
        if (String(input).endsWith("/api/qa/capture"))
          return Response.json({ kinds: [], repos: [] });
        post(input);
        return sse([
          ["turn", { answerId: "a1", conversationId: "urn:c:1", turn: 1 }],
          [
            "sentence",
            {
              index: 0,
              text: "Reboot it [S1].",
              citations: [cite("S1", "checking")],
              uncited: false,
              heading: false,
              provenance: null,
            },
          ],
          ["verdict", { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null }],
          ["done", { answerId: "a1", cutOff: false }],
        ]);
      }),
    );
    const { container } = renderAt(null);
    await userEvent.type(screen.getByLabelText("Ask a question"), "How?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    // The page is now the conversation's: its label says follow-up.
    await screen.findByLabelText("Ask a follow-up");
    await waitFor(() =>
      expect(container.querySelector("[data-slot=turn]")?.getAttribute("data-status")).toBe("done"),
    );
    expect(container.querySelector("[data-slot=citation-chip]")?.getAttribute("data-state")).toBe(
      "supported",
    );
    expect(container.querySelectorAll("[data-slot=turn]")).toHaveLength(1);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("rejects when the stream ends before a turn event, and leaves the busy state (TASK-25 T005)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) =>
        isHistory(input, init)
          ? emptyHistory()
          : sse([["sources", { searched: ["demo"], timedOut: [], failed: [] }]]),
      ),
    );
    renderAt("urn:c:1");
    await userEvent.type(screen.getByLabelText("Ask a follow-up"), "How?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() =>
      expect(screen.getByText("The stream ended before the server claimed the turn.")).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
    expect((screen.getByLabelText("Ask a follow-up") as HTMLTextAreaElement).value).toBe("How?");
  });
});

describe("TurnView freshness (TASK-25 T007)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    freshness.resetFreshness();
    vi.mocked(freshness.loadFreshness).mockClear();
  });

  it("loads freshness once for two chips in two sentences of one answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          ["S1", "S2"].map((handle) => ({
            handle,
            source: "demo",
            state: "fresh",
            cited: "v1",
            current: { known: true, version: "v1" },
            versionBasis: "exact",
          })),
        ),
      ),
    );
    let turn = newTurn("k", "Q?");
    for (const [i, h] of ["S1", "S2"].entries()) {
      turn = applyEvent(turn, {
        type: "sentence",
        data: {
          index: i,
          text: `Claim ${h} [${h}].`,
          citations: [{ ...cite(h, "supported"), snippet: `Snippet of ${h}.` }],
          uncited: false,
          heading: false,
          provenance: null,
        },
      });
    }
    turn = { ...turn, answerId: "ans-1" };
    render(<TurnView turn={turn} />);
    await userEvent.hover(screen.getByRole("button", { name: /S1/ }));
    await waitFor(() => expect(freshness.loadFreshness).toHaveBeenCalledTimes(1));
    await userEvent.unhover(screen.getByRole("button", { name: /S1/ }));
    await userEvent.hover(screen.getByRole("button", { name: /S2/ }));
    await waitFor(() => expect(screen.getByText("Snippet of S2.")).toBeTruthy());
    expect(freshness.loadFreshness).toHaveBeenCalledTimes(1);
  });
});

describe("TurnView live regions (TASK-25 T003)", () => {
  const sentence = (t: ReturnType<typeof newTurn>) =>
    applyEvent(t, {
      type: "sentence",
      data: {
        index: 0,
        text: "A [S1].",
        citations: [cite("S1", "checking")],
        uncited: false,
        heading: false,
        provenance: null,
      },
    });
  const live = (el: Element) =>
    el.closest("[aria-live], [role=status], [role=alert], [role=log]") !== null;

  it("does not make the answer container a live region", () => {
    const { container } = render(<TurnView turn={sentence(newTurn("k", "Q?"))} />);
    const answer = container.querySelector("[data-slot=citation-chip]")?.closest("div");
    expect(answer).not.toBeNull();
    expect(answer?.closest("[data-slot=turn]")?.querySelector("[aria-live]")).toBeNull();
    expect(live(answer as Element)).toBe(false);
  });

  it("marks the searching line role=status", () => {
    render(<TurnView turn={newTurn("k", "Q?")} />);
    expect(screen.getByText("Searching sources...").getAttribute("role")).toBe("status");
  });

  it("announces 'Answer finished.' once, only after a final status with sentences", () => {
    const announce = (c: HTMLElement) => c.querySelector("[data-slot=turn-announce]");
    const streaming = render(<TurnView turn={sentence(newTurn("k", "Q?"))} />);
    expect(announce(streaming.container)?.getAttribute("role")).toBe("status");
    expect(announce(streaming.container)?.textContent).toBe("");
    streaming.rerender(
      <TurnView
        turn={applyEvent(sentence(newTurn("k", "Q?")), {
          type: "done",
          data: { answerId: "a", cutOff: false },
        })}
      />,
    );
    expect(announce(streaming.container)?.textContent).toBe("Answer finished.");
    streaming.unmount();
    const empty = render(
      <TurnView
        turn={applyEvent(newTurn("k", "Q?"), {
          type: "done",
          data: { answerId: "a", cutOff: false },
        })}
      />,
    );
    expect(announce(empty.container)?.textContent).toBe("");
  });

  it("changes no live region when a chip verdict changes", () => {
    const t = sentence(newTurn("k", "Q?"));
    const { container, rerender } = render(<TurnView turn={t} />);
    const regions = () =>
      [...container.querySelectorAll("[role=status], [role=alert], [aria-live]")].map(
        (e) => e.textContent,
      );
    const before = regions();
    rerender(
      <TurnView
        turn={applyEvent(t, {
          type: "verdict",
          data: { sentenceIndex: 0, handle: "S1", level3: "unsupported", reason: null },
        })}
      />,
    );
    expect(regions()).toEqual(before);
  });
});

describe("TurnView display blocks", () => {
  const part = {
    id: "display-call-1",
    kind: "table" as const,
    handle: "S1",
    caption: "VMs on node-example-01",
    cap: null,
    fallbackText: "VM | Name\n9001 | vm-example-01",
    asOf: "2026-12-10T10:00:00.000Z",
    openFullSize: "/",
    payload: {
      columns: [
        { key: "vmid", label: "VM", type: "number" as const },
        { key: "name", label: "Name", type: "text" as const },
      ],
      rows: [{ vmid: 9001, name: "vm-example-01" }],
    },
  };
  const sentence = {
    index: 0,
    text: "Here is the list [S1].",
    citations: [cite("S1", "supported")],
    uncited: false,
    heading: false,
    provenance: null,
  };

  it("shows the blocks after the answer text, live", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, { type: "sentence", data: sentence });
    t = applyEvent(t, { type: "display", data: part });
    const { container } = render(<TurnView turn={t} />);
    const text = container.querySelector("[data-slot=sentence]");
    const block = container.querySelector("[data-slot=display-block]");
    expect(block?.getAttribute("data-kind")).toBe("table");
    expect(
      text && block && text.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("vm-example-01")).toBeTruthy();
  });

  it("shows an unknown kind as its text fallback", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "display",
      data: { ...part, kind: "heatmap", payload: {}, fallbackText: "row one" },
    });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=display-fallback]")?.textContent).toBe("row one");
  });

  it("shows nothing extra for a turn without displays", () => {
    const { container } = render(<TurnView turn={newTurn("k", "Q?")} />);
    expect(container.querySelector("[data-slot=displays]")).toBeNull();
  });

  it("shows a reloaded answer's displays and the Raw result of a step", async () => {
    const answer = {
      answerId: "a1",
      conversationId: "c1",
      turn: 1,
      actor: { kind: "operator" },
      asked: "2026-12-10T10:00:00.000Z",
      question: "Q?",
      state: "done",
      sources: { searched: [], timedOut: [], failed: [] },
      sentences: [],
      retracted: false,
      abstain: null,
      level3: "finished",
      finishedAt: "2026-12-10T10:00:05.000Z",
      cutOff: false,
      displays: [part],
      toolCalls: [
        {
          callId: "c1",
          operation: "list_vms",
          arguments: {},
          state: "succeeded",
          durationMs: 5,
          summary: "1 VM",
          handle: "S1",
          rawResult: '{"vms":[{"vmid":9001}]}',
        },
      ],
    } as unknown as AnswerView;
    const turn = turnFromAnswer(answer);
    expect(turn.displays).toHaveLength(1);
    const { container } = render(<TurnView turn={turn} />);
    expect(container.querySelector("[data-slot=display-block]")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /1 tool call$/ }));
    await userEvent.click(screen.getByRole("button", { name: "Raw result" }));
    expect(container.querySelector("[data-slot=tool-row-raw-result]")?.textContent).toBe(
      '{"vms":[{"vmid":9001}]}',
    );
  });
});
