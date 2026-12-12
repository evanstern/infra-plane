// Spec 071 D4: personal is a label. The composer has no choice and the Sources line marks a
// personal source. Spec 082: the personal marks come from the engine list, an engine's name links to
// its page, and Settings points at the Estate.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskScreen } from "../app/components/ask-screen";
import { TurnView } from "../app/components/qa-conversation";
import { EnginesLinkSection } from "../app/components/settings/engines-link-section";
import { sourceLabel } from "../app/lib/personal-sources";
import { turnFromAnswer } from "../app/lib/qa-review";
import { resetSession } from "../app/lib/qa-session";
import { applyEvent, newTurn } from "./qa-turn-fixture";
import { DONE_FRAME, wireFrames } from "./qa-wire";

const engineRow = (name: string, personal: boolean) => ({
  name,
  adapter: "source-mcp",
  personal,
  kind: "document",
  state: "not-searched",
  lastSearch: null,
  versions: "as-indexed",
  citations: { count: 0, answersCiting: 0, answers: 0 },
  needsYou: 0,
});
const notes = engineRow("notes", true);
const docs = engineRow("wiki", false);

const stream = () =>
  wireFrames([
    ["turn", { answerId: "a1", conversationId: "urn:c:9", turn: 1 }],
    ["sources", { searched: ["docs", "notes"], timedOut: [], failed: [] }],
    ["done", { answerId: "a1", cutOff: false }],
  ]) + DONE_FRAME;

function stubFetch(engines: ReturnType<typeof engineRow>[] | null) {
  const posts: Record<string, unknown>[] = [];
  const mock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/engines")) {
      return engines === null
        ? new Response("no", { status: 500 })
        : Response.json({ engines, adapters: engines.length > 0 ? 1 : 0 });
    }
    if (url.endsWith("/api/qa/conversations"))
      return Response.json({ items: [], nextCursor: null });
    if (url.includes("/api/qa/conversations/")) {
      return Response.json({
        conversationId: "urn:c:9",
        actor: { kind: "operator", subject: "op", issuer: "https://idp.example.internal" },
        started: "2026-05-01T10:00:00.000Z",
        lastTurnAt: "2026-05-01T10:00:00.000Z",
        turnCount: 0,
        firstQuestion: "",
        running: false,
        turns: [],
      });
    }
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response(stream(), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    return new Response("no", { status: 500 });
  });
  vi.stubGlobal("fetch", mock);
  return posts;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/ask", element: <AskScreen conversationId={null} /> },
      { path: "/ask/:id", element: <AskScreen conversationId="urn:c:9" /> },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetSession();
});

describe("the composer", () => {
  it("has no personal-sources choice, and a question carries none", async () => {
    const posts = stubFetch([notes, docs]);
    renderAt("/ask");
    await userEvent.type(await screen.findByLabelText("Ask a question"), "Where is my spare disk?");
    expect(screen.queryByRole("checkbox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).not.toHaveProperty("personalSources");
  });
});

describe("the Sources line", () => {
  it("labels a configured personal source, live and from a stored answer", async () => {
    stubFetch([notes, docs]);
    expect(sourceLabel("notes", ["notes"])).toBe("notes (personal)");
    expect(sourceLabel("docs", ["notes"])).toBe("docs");
    expect(sourceLabel("notes", [])).toBe("notes");

    const turn = applyEvent(newTurn("k", "q"), {
      type: "sources",
      data: { searched: ["docs", "notes"], timedOut: [], failed: [] },
    });
    render(<TurnView turn={turn} />);
    await waitFor(() =>
      expect(screen.getByText(/Sources searched:/).textContent).toBe(
        "Sources searched: docs, notes (personal)",
      ),
    );
    // An engine's name is a link to its page; docs is not an engine here, so it is plain.
    expect(screen.getByRole("link", { name: "notes" }).getAttribute("href")).toBe(
      "/estate/engines/notes",
    );
    expect(screen.queryByRole("link", { name: "docs" })).toBeNull();
    cleanup();

    const stored = turnFromAnswer({
      answerId: "a1",
      conversationId: "c1",
      turn: 1,
      actor: { kind: "operator", subject: "op", issuer: "https://idp.example.internal" },
      asked: "2026-05-01T10:00:00.000Z",
      question: "q",
      state: "answered",
      sources: { searched: ["docs", "notes"], timedOut: [], failed: [] },
      sentences: [],
      retracted: false,
      abstain: null,
      level3: "finished",
      finishedAt: null,
      cutOff: false,
    });
    expect(stored.searched).toEqual(["docs", "notes"]);
    expect(stored).not.toHaveProperty("optedIn");
  });

  it("shows no mark when the configured sources cannot be read", async () => {
    stubFetch(null);
    const turn = applyEvent(newTurn("k", "q"), {
      type: "sources",
      data: { searched: ["docs", "notes"], timedOut: [], failed: [] },
    });
    render(<TurnView turn={turn} />);
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(screen.getByText(/Sources searched:/).textContent).toBe("Sources searched: docs, notes");
  });
});

describe("Settings", () => {
  const renderSection = () => {
    const router = createMemoryRouter([{ path: "/", element: <EnginesLinkSection /> }]);
    return render(<RouterProvider router={router} />);
  };

  it("points at the Estate when an engine is configured, and lists no source", async () => {
    stubFetch([notes, docs]);
    renderSection();
    const link = await screen.findByRole("link", { name: "Open the context engines" });
    expect(link.getAttribute("href")).toBe("/estate/engines");
    expect(screen.getByText(/Context engines are now in the Estate\./)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("is absent with no engine, and when the read fails", async () => {
    stubFetch([]);
    const { container } = renderSection();
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(container.querySelector("[data-slot=engines-link]")).toBeNull();
    cleanup();
    stubFetch(null);
    const failed = renderSection();
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(failed.container.querySelector("[data-slot=engines-link]")).toBeNull();
  });
});

describe("An engine that did not answer", () => {
  it("is named under Not searched with its reason; a built-in source keeps its own line", async () => {
    stubFetch([notes, docs]);
    const turn = applyEvent(newTurn("k", "q"), {
      type: "sources",
      data: {
        searched: ["docs", "notes", "wiki", "hypervisor"],
        timedOut: ["wiki", "hypervisor"],
        failed: ["notes"],
      },
    });
    const router = createMemoryRouter([{ path: "/", element: <TurnView turn={turn} /> }]);
    const { container } = render(<RouterProvider router={router} />);
    await waitFor(() =>
      expect(container.querySelector("[data-slot=sources-not-searched]")?.textContent).toBe(
        "Not searched: wiki (did not answer in time), notes (personal) (failed)",
      ),
    );
    expect(container.querySelector("[data-slot=sources-timed-out]")?.textContent).toBe(
      "Did not respond in time: hypervisor",
    );
    expect(
      within(container.querySelector("[data-slot=sources-not-searched]") as HTMLElement)
        .getByRole("link", { name: "wiki" })
        .getAttribute("href"),
    ).toBe("/estate/engines/wiki");
  });
});
