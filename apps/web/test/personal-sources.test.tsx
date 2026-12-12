// Spec 071 T006: the Personal sources toggle in the composer, the Sources line, and Settings > Sources.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskScreen } from "../app/components/ask-screen";
import { TurnView } from "../app/components/qa-conversation";
import { SourcesSection } from "../app/components/settings/sources-section";
import {
  personalChoice,
  rememberPersonalChoice,
  resetPersonalChoices,
  sourceLabel,
} from "../app/lib/personal-sources";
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

const stream = (optedIn: string[]) =>
  wireFrames([
    ["turn", { answerId: "a1", conversationId: "urn:c:9", turn: 1 }],
    ["sources", { searched: ["docs", "notes"], timedOut: [], failed: [], optedIn }],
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
      return new Response(stream(posts.at(-1)?.personalSources ? ["notes"] : []), {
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

const toggle = () => screen.queryByRole("checkbox", { name: "Personal sources" });

describe("the Personal sources toggle", () => {
  it("is absent when no personal source is configured, or the list cannot be read", async () => {
    stubFetch([docs]);
    renderAt("/ask");
    await screen.findByLabelText("Ask a question");
    await waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.some((c) => String(c[0]).endsWith("/api/settings/sources")),
      ).toBe(true),
    );
    expect(toggle()).toBeNull();
    cleanup();
    stubFetch(null);
    renderAt("/ask");
    await screen.findByLabelText("Ask a question");
    expect(toggle()).toBeNull();
  });

  it("is off by default, and a question then carries no personalSources", async () => {
    const posts = stubFetch([notes, docs]);
    renderAt("/ask");
    const box = (await screen.findByRole("checkbox", {
      name: "Personal sources",
    })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await userEvent.type(screen.getByLabelText("Ask a question"), "Where is my spare disk?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).not.toHaveProperty("personalSources");
  });

  it("sends personalSources true once switched on, and remembers it for the conversation", async () => {
    const posts = stubFetch([notes]);
    renderAt("/ask");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Personal sources" }));
    await userEvent.type(screen.getByLabelText("Ask a question"), "Where is my spare disk?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ personalSources: true });
    // The address moved to the new conversation: the choice is still on there.
    const follow = (await screen.findByRole("checkbox", {
      name: "Personal sources",
    })) as HTMLInputElement;
    await waitFor(() => expect(follow.checked).toBe(true));
    expect(personalChoice("urn:c:9")).toBe(true);
    // A new conversation starts off again.
    expect(personalChoice(null)).toBe(false);
  });

  it("keeps the choice per conversation", () => {
    resetPersonalChoices();
    expect(personalChoice("urn:c:1")).toBe(false);
    rememberPersonalChoice("urn:c:1", true);
    expect(personalChoice("urn:c:1")).toBe(true);
    expect(personalChoice("urn:c:2")).toBe(false);
    rememberPersonalChoice("urn:c:1", false);
    expect(personalChoice("urn:c:1")).toBe(false);
  });
});

describe("the Sources line", () => {
  it("marks an opted-in personal source, live and from a stored answer", () => {
    expect(sourceLabel("notes", ["notes"])).toBe("notes (personal)");
    expect(sourceLabel("docs", ["notes"])).toBe("docs");
    expect(sourceLabel("notes", undefined)).toBe("notes");

    const turn = applyEvent(newTurn("k", "q"), {
      type: "sources",
      data: {
        searched: ["docs", "notes"],
        timedOut: [],
        failed: [],
        optedIn: ["notes"],
      },
    });
    render(<TurnView turn={turn} />);
    expect(screen.getByText(/Sources searched:/).textContent).toBe(
      "Sources searched: docs, notes (personal)",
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
      sources: { searched: ["docs", "notes"], timedOut: [], failed: [], optedIn: ["notes"] },
      sentences: [],
      retracted: false,
      abstain: null,
      level3: "finished",
      finishedAt: null,
      cutOff: false,
    });
    expect(stored.optedIn).toEqual(["notes"]);
  });

  it("shows no mark when the toggle was off", () => {
    const turn = applyEvent(newTurn("k", "q"), {
      type: "sources",
      data: {
        searched: ["docs"],
        timedOut: [],
        failed: [],
      },
    });
    render(<TurnView turn={turn} />);
    expect(screen.getByText(/Sources searched:/).textContent).toBe("Sources searched: docs");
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
