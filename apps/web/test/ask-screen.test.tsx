// Spec 029, User Story 2: the History rail layout of the Ask screen.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskScreen } from "../app/components/ask-screen";
import { TurnView } from "../app/components/qa-conversation";
import { newestFirst, railAge, railTurns } from "../app/lib/qa-rail";
import type { ConversationSummary } from "../app/lib/qa-review";
import { resetSession } from "../app/lib/qa-session";
import { type CitationView, citationSummary } from "../app/lib/qa-turn";
import { applyEvent, newTurn } from "./qa-turn-fixture";
import { DONE_FRAME, wireFrames } from "./qa-wire";

const op = { kind: "operator" as const, subject: "op-1", issuer: "https://idp.example.internal" };
const summary = (id: string, q: string, turns: number, last: string): ConversationSummary => ({
  conversationId: id,
  actor: op,
  started: last,
  lastTurnAt: last,
  turnCount: turns,
  firstQuestion: q,
  running: false,
});
const NOW = new Date();
const iso = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString();
const LIST = [
  summary("urn:c:1", "Why did vm-example-01 restart?", 1, iso(0)),
  summary("urn:c:2", "Backup schedule for node-example-01", 3, iso(1)),
];

const isList = (input: unknown) => String(input).endsWith("/api/qa/conversations");
const isHistory = (input: unknown, init?: RequestInit) =>
  (init?.method ?? "GET") === "GET" && String(input).includes("/api/qa/conversations/");
const emptyHistory = (id: string) =>
  Response.json({ ...LIST[0], conversationId: id, turnCount: 0, firstQuestion: "", turns: [] });

function stubFetch(
  list: () => Response | Promise<Response> = () => Response.json({ items: LIST, nextCursor: null }),
  post?: () => Response,
) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    if (isList(input)) return list();
    if (isHistory(input, init)) return emptyHistory("urn:c:1");
    if (post) return post();
    return new Response("no", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/ask", element: <AskScreen conversationId={null} /> },
      { path: "/ask/:id", element: <AskScreen conversationId="urn:c:1" /> },
      { path: "/conversations", element: <p>All the conversations</p> },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const rail = () =>
  screen.getAllByRole("navigation", { name: "Conversation history" })[0] as HTMLElement;

afterEach(() => {
  vi.unstubAllGlobals();
  resetSession();
});

describe("History rail", () => {
  it("lists the first page newest first, each a link with question, age and turns, the current one marked", async () => {
    stubFetch();
    renderAt("/ask/urn:c:1");
    const first = await within(rail()).findByRole("link", {
      name: /Why did vm-example-01 restart\?/,
    });
    expect(first.getAttribute("href")).toBe("/ask/urn%3Ac%3A1");
    expect(first.textContent).toContain("Today, 1 turn");
    expect(first.getAttribute("aria-current")).toBe("page");
    const second = within(rail()).getByRole("link", { name: /Backup schedule/ });
    expect(second.textContent).toContain("Yesterday, 3 turns");
    expect(second.getAttribute("aria-current")).toBeNull();
    const links = within(rail())
      .getAllByRole("link")
      .map((l) => l.textContent);
    expect(links.indexOf(first.textContent)).toBeLessThan(links.indexOf(second.textContent));
  });

  it("sorts newest first even when the list arrives in another order", () => {
    const sorted = newestFirst([LIST[1] as ConversationSummary, LIST[0] as ConversationSummary]);
    expect(sorted.map((c) => c.conversationId)).toEqual(["urn:c:1", "urn:c:2"]);
  });

  it("asks the list API once on arrival, for the first page only", async () => {
    const fetchMock = stubFetch();
    renderAt("/ask");
    await within(rail()).findByRole("link", { name: /Backup schedule/ });
    const lists = fetchMock.mock.calls.filter(([i]) => isList(i));
    expect(lists).toHaveLength(1);
    expect(String(lists[0]?.[0])).not.toContain("cursor");
  });

  it("marks no conversation on a new one, and links to All conversations", async () => {
    stubFetch();
    renderAt("/ask");
    await within(rail()).findByRole("link", { name: /Backup schedule/ });
    expect(rail().querySelector("[aria-current]")).toBeNull();
    await userEvent.click(within(rail()).getByRole("link", { name: "All conversations" }));
    expect(await screen.findByText("All the conversations")).toBeTruthy();
  });

  it("New conversation lands on /ask with an empty conversation", async () => {
    stubFetch();
    const { router } = renderAt("/ask/urn:c:1");
    await userEvent.click(within(rail()).getByRole("link", { name: "New conversation" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/ask"));
    expect(screen.getByLabelText("Ask a question")).toBeTruthy();
    expect(document.querySelectorAll("[data-slot=turn]")).toHaveLength(0);
  });

  it("shows a short error line when the list fails, and the conversation still works", async () => {
    stubFetch(() => Response.json({ error: { code: "internal", message: "x" } }, { status: 500 }));
    renderAt("/ask/urn:c:1");
    expect(
      (await within(rail()).findByText("Conversations could not be loaded.")).textContent,
    ).toBeTruthy();
    expect(within(rail()).queryByRole("list")).toBeNull();
    expect(screen.getByLabelText("Ask a follow-up")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
  });

  it("shows a conversation just claimed without a reload", async () => {
    let lists = 0;
    const claimed = summary("urn:c:9", "A brand new question", 1, iso(0));
    stubFetch(
      () => Response.json({ items: lists++ === 0 ? [] : [claimed], nextCursor: null }),
      () =>
        new Response(
          wireFrames([
            ["turn", { answerId: "a1", conversationId: "urn:c:9", turn: 1 }],
            ["done", { answerId: "a1", cutOff: false }],
          ]) + DONE_FRAME,
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
    );
    renderAt("/ask");
    expect(await within(rail()).findByText("No conversations yet.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Ask a question"), "A brand new question");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    const link = await within(rail()).findByRole("link", { name: /A brand new question/ });
    expect(link.getAttribute("href")).toBe("/ask/urn%3Ac%3A9");
    expect(link.getAttribute("aria-current")).toBeNull();
  });
});

describe("History rail on a narrow screen", () => {
  it("opens from a labelled button in a dialog, closes on Escape and returns focus to the button", async () => {
    stubFetch();
    renderAt("/ask/urn:c:1");
    const button = screen.getByRole("button", { name: "Conversations" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Conversations" });
    expect(await within(dialog).findByRole("link", { name: /Backup schedule/ })).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("closes when a link in it is followed", async () => {
    stubFetch();
    const { router } = renderAt("/ask/urn:c:1");
    await userEvent.click(screen.getByRole("button", { name: "Conversations" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("link", { name: "New conversation" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/ask"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("the layout around the conversation", () => {
  it("keeps the heading, the intro line and the prompt", async () => {
    stubFetch();
    renderAt("/ask");
    expect(screen.getByRole("heading", { name: "Ask", exact: true })).toBeTruthy();
    expect(screen.getByText(/Answers cite the sources they draw on/)).toBeTruthy();
    const field = screen.getByLabelText("Ask a question") as HTMLTextAreaElement;
    expect(field.maxLength).toBe(2000);
    expect(screen.getByRole("button", { name: "Ask", exact: true })).toBeTruthy();
    // The conversation area is a labelled scroll region and not a live region.
    const area = screen.getByRole("region", { name: "Conversation" });
    expect(area.getAttribute("aria-live")).toBeNull();
  });
});

const cite = (handle: string, level3: CitationView["level3"], title = "Runbook"): CitationView => ({
  handle,
  source: "docs",
  title,
  snippet: "x",
  ref: { locator: "r", version: "v1", url: null },
  updatedAt: "2026-12-08T09:00:00Z",
  kind: "document",
  level1: "pass",
  level2: "pass",
  level3,
  level3Reason: null,
});
const sentence = (index: number, cites: CitationView[]) => ({
  index,
  text: `Claim ${index} ${cites.map((c) => `[${c.handle}]`).join("")}.`,
  citations: cites,
  uncited: false,
  heading: false,
});

describe("sources line and count pills under an answer", () => {
  it("names the cited sources once each and counts citations by state, once per handle", () => {
    const s = citationSummary([
      sentence(0, [cite("S1", "supported", "Backup runbook")]),
      sentence(1, [cite("S1", "supported", "Backup runbook"), cite("S2", "checking", "Event log")]),
      sentence(2, [cite("S3", "unsupported", "Backup runbook")]),
    ]);
    expect(s.sources).toEqual(["Backup runbook", "Event log"]);
    expect(s.counts).toEqual({ supported: 1, checking: 1, unsupported: 1 });
  });

  it("counts a supported citation as stale once its freshness says so", () => {
    const s = citationSummary(
      [sentence(0, [cite("S1", "supported"), cite("S2", "supported")])],
      (h) => h === "S2",
    );
    expect(s.counts).toEqual({ supported: 1, stale: 1 });
  });

  it("renders the line and the pills in the turn, updating as a verdict settles", () => {
    let t = applyEvent(newTurn("k", "Q?"), {
      type: "sentence",
      data: sentence(0, [
        cite("S1", "checking", "Event log"),
        cite("S2", "supported", "backups.md"),
      ]),
    });
    const { container, rerender } = render(<TurnView turn={t} />);
    const box = () => container.querySelector("[data-slot=answer-sources]");
    expect(box()?.textContent).toContain("Event log, backups.md");
    expect(box()?.textContent).toContain("1 checking");
    expect(box()?.textContent).toContain("1 supported");
    t = applyEvent(t, {
      type: "verdict",
      data: { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null },
    });
    rerender(<TurnView turn={t} />);
    expect(box()?.textContent).toContain("2 supported");
    expect(box()?.textContent).not.toContain("checking");
  });

  it("shows no line for an answer with no citations, and keeps the sources searched", () => {
    const t = applyEvent(newTurn("k", "Q?"), {
      type: "sources",
      data: { searched: ["docs"], timedOut: [], failed: [] },
    });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=answer-sources]")).toBeNull();
    expect(container.querySelector("[data-slot=sources-searched]")).not.toBeNull();
  });
});

describe("rail labels", () => {
  const now = new Date(2026, 11, 9, 15, 0, 0).getTime();
  const at = (d: number, h = 9) => new Date(2026, 11, 9 - d, h, 0, 0).toISOString();
  it("reads Today, Yesterday, a weekday, Last week, then the date", () => {
    expect(railAge(at(0, 1), now)).toBe("Today");
    expect(railAge(at(1, 23), now)).toBe("Yesterday");
    expect(railAge(at(3), now)).toBe(
      new Date(at(3)).toLocaleDateString(undefined, { weekday: "short" }),
    );
    expect(railAge(at(8), now)).toBe("Last week");
    expect(railAge(at(30), now)).toBe(
      new Date(at(30)).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    );
  });
  it("counts turns", () => {
    expect([railTurns(1), railTurns(3)]).toEqual(["1 turn", "3 turns"]);
  });
});

describe("signed out", () => {
  it("shows the sign-in card at /ask and makes no request for the rail", async () => {
    const { default: App } = await import("../app/root");
    const fetchMock = stubFetch();
    const props = { loaderData: { operator: null, csrf: null, theme: "system" } };
    render(
      <MemoryRouter initialEntries={["/ask"]}>
        {App(props as unknown as Parameters<typeof App>[0])}
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Conversation history" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
