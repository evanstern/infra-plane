// Spec 071 D4: personal is a label. The composer has no choice, the Sources line marks a personal
// source, and Settings > Sources lists it.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskScreen } from "../app/components/ask-screen";
import { TurnView } from "../app/components/qa-conversation";
import { SourcesSection } from "../app/components/settings/sources-section";
import { sourceLabel } from "../app/lib/personal-sources";
import { turnFromAnswer } from "../app/lib/qa-review";
import { resetSession } from "../app/lib/qa-session";
import { applyEvent, newTurn } from "./qa-turn-fixture";
import { DONE_FRAME, wireFrames } from "./qa-wire";

const notes = {
  name: "notes",
  kind: "document",
  personal: true,
  versionBasis: "as-indexed",
  lastOutcome: "never",
  lastAt: null,
} as const;
const docs = {
  ...notes,
  name: "wiki",
  personal: false,
  lastOutcome: "ok",
  lastAt: "2026-05-01T10:00:00.000Z",
};

const stream = () =>
  wireFrames([
    ["turn", { answerId: "a1", conversationId: "urn:c:9", turn: 1 }],
    ["sources", { searched: ["docs", "notes"], timedOut: [], failed: [] }],
    ["done", { answerId: "a1", cutOff: false }],
  ]) + DONE_FRAME;

function stubFetch(sources: unknown) {
  const posts: Record<string, unknown>[] = [];
  const mock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/settings/sources")) {
      return sources === null ? new Response("no", { status: 500 }) : Response.json({ sources });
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

describe("Settings > Sources", () => {
  it("lists each configured source with its kind, personal flag, version basis and last search", async () => {
    stubFetch([notes, docs]);
    render(<SourcesSection />);
    const table = await screen.findByRole("table", { name: "Configured sources" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(
      within(rows[0] as HTMLElement)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["notes", "Documents", "Yes", "As indexed", "Not searched yet"]);
    expect(within(rows[1] as HTMLElement).getByText(/^Answered, /)).toBeTruthy();
  });

  it("is absent with no source, and says so when the read fails", async () => {
    stubFetch([]);
    const { container } = render(<SourcesSection />);
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(container.querySelector("[data-slot=sources-settings]")).toBeNull();
    cleanup();
    stubFetch(null);
    render(<SourcesSection />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The configured sources could not be read.",
    );
  });
});
