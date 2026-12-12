// Spec 033, T005: the panel (SPEC 11.2 to 11.4, 11.12, 11.14): header, context bar, cards, the
// suggestion slot, and the narrow sheet with its minimised bar.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContextBar } from "../app/components/assistant/context-bar";
import { HereICanCard } from "../app/components/assistant/here-i-can-card";
import { NowLookingCard, ViewMarker } from "../app/components/assistant/now-looking-card";
import { SuggestionSlot } from "../app/components/assistant/suggestion-slot";
import { plainSuggestions } from "../app/lib/assist";
import { resetSession } from "../app/lib/qa-session";
import { suggestionsFor, vmView } from "../app/lib/views";
import { go, harness, setup, stubWidth } from "./assistant-harness";
import { DONE_FRAME, wireFrames } from "./qa-wire";

beforeEach(() => {
  stubWidth(1440);
  localStorage.clear();
  // Earlier turns of a conversation are fetched when the panel holds one; none exist here.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("no", { status: 404 })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetSession();
});

const panel = () => screen.queryByRole("complementary", { name: "Assistant" });
// Routes with loaders render a moment after the router is made; wait for the page, then open.
const open = async () => {
  await screen.findByRole("button", { name: /^Assistant/ });
  await act(async () => harness.api.toggle());
};
const status = () => screen.getByRole("status", { name: "Context change" });

const vm = vmView(
  { vm: { name: "demo-web" } },
  { params: { vmid: "9001" }, ancestors: [] },
) as NonNullable<ReturnType<typeof vmView>>;

describe("panel header", () => {
  it("holds the title and the four controls, with the mode named as the current one", async () => {
    setup("/estate");
    await open();
    const p = panel() as HTMLElement;
    expect(within(p).getByRole("heading", { name: "Assistant" })).toBeTruthy();
    expect(within(p).getByRole("button", { name: "New conversation" })).toBeTruthy();
    expect(within(p).getByRole("link", { name: "Open in Ask" }).getAttribute("href")).toBe("/ask");
    const mode = within(p).getByRole("button", { name: "Panel mode: docked. Switch to overlay." });
    expect(mode.textContent).toBe("Docked");
    expect(within(p).getByRole("button", { name: "Close assistant" })).toBeTruthy();

    await userEvent.click(mode);
    expect(
      within(p).getByRole("button", { name: "Panel mode: overlay. Switch to docked." }).textContent,
    ).toBe("Overlay");
    expect(localStorage.getItem("ip-assistant-mode")).toBe("overlay");
  });

  it("closes with Close and puts focus back on the opener", async () => {
    setup("/estate");
    const button = screen.getByRole("button", { name: /^Assistant/ });
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("button", { name: "Close assistant" }));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("hides the mode toggle between 700 and 1000 px", async () => {
    stubWidth(820);
    setup("/estate");
    await open();
    expect(screen.queryByRole("button", { name: /Panel mode/ })).toBeNull();
  });

  it("stays open and unchanged when docked, and closes on navigation when overlay", async () => {
    const docked = setup("/estate", "docked");
    await open();
    await go(docked.router, "/plans");
    expect(panel()).not.toBeNull();
    docked.unmount();

    const overlay = setup("/estate", "overlay");
    await open();
    expect(panel()).not.toBeNull();
    await go(overlay.router, "/plans");
    expect(panel()).toBeNull();
    await open();
    expect(panel()).not.toBeNull();
  });
});

describe("context bar", () => {
  it("is pinned between the header and the conversation, collapsed, naming the view", async () => {
    setup("/estate/vms/9001/backups");
    await open();
    const p = panel() as HTMLElement;
    const toggle = within(p).getByRole("button", { name: /demo-web · Backups tab/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("base tools");
    const header = within(p).getByRole("heading", { name: "Assistant" });
    const conversation = within(p).getByRole("region", { name: "Conversation" });
    const order = (a: Node, b: Node) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(order(header, toggle)).toBeTruthy();
    expect(order(toggle, conversation)).toBeTruthy();
    // The conversation scrolls on its own; the bar is not inside it.
    expect(conversation.contains(toggle)).toBe(false);
  });

  it("expands to the tools text and collapses on activation and on Escape", async () => {
    setup("/estate");
    await open();
    const p = panel() as HTMLElement;
    const toggle = within(p).getByRole("button", { name: /Estate/ });
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(p).getByRole("heading", { name: "Tools here" })).toBeTruthy();
    expect(p.querySelector("[data-slot=context-sent]")?.textContent).toBe("Context sent: none");
    expect(within(p).queryByText(/Leave this view out/)).toBeNull();

    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(toggle);
    toggle.focus();
    await userEvent.keyboard("{Escape}");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel()).not.toBeNull();
  });

  it("collapses first on Escape, then closes an overlay, and never closes a docked panel", async () => {
    const overlay = setup("/estate", "overlay");
    await open();
    const toggle = within(panel() as HTMLElement).getByRole("button", { name: /Estate/ });
    await userEvent.click(toggle);
    await userEvent.keyboard("{Escape}");
    expect(panel()).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.keyboard("{Escape}");
    expect(panel()).toBeNull();
    overlay.unmount();

    setup("/estate", "docked");
    await open();
    await userEvent.keyboard("{Escape}");
    expect(panel()).not.toBeNull();
  });

  it("announces a view change politely only once the conversation has a turn", async () => {
    const { router } = setup("/estate");
    await open();
    expect(status().getAttribute("aria-live")).toBe("polite");
    await go(router, "/plans");
    expect(status().textContent).toBe("");
    await act(async () => harness.api.noteAsked("c-1"));
    await go(router, "/estate/vms/9001");
    expect(status().textContent).toBe("Now looking at demo-web. base tools.");
    await go(router, "/estate/nodes/node-a");
    expect(status().textContent).toBe("Now looking at node-a. base tools.");
  });

  it("renders standalone from its props", () => {
    const onChange = vi.fn();
    render(
      <ContextBar
        view={vm}
        profileId="base"
        profileState={{ status: "loading", profile: null }}
        context={{}}
        leftOut={false}
        onLeftOutChange={() => {}}
        hasTurns={false}
        expanded={false}
        onExpandedChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /demo-web/ }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe("cards", () => {
  it("opens with a Here I can card holding the view's suggestions; choosing one fills the prompt", async () => {
    setup("/estate/vms/9001");
    await open();
    const p = panel() as HTMLElement;
    expect(within(p).getByRole("heading", { name: "Here I can" })).toBeTruthy();
    expect(within(p).queryByText(/Now looking at/)).toBeNull();
    await userEvent.click(
      within(p).getByRole("button", { name: "When was demo-web last backed up?" }),
    );
    expect((screen.getByLabelText("Ask the assistant") as HTMLTextAreaElement).value).toBe(
      "When was demo-web last backed up?",
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Ask the assistant"));
  });

  it("adds one Now looking at card for the current view, and removes it on return", async () => {
    const { router } = setup("/estate/vms/9001");
    await open();
    await act(async () => harness.api.noteAsked("c-1"));
    const p = panel() as HTMLElement;
    expect(within(p).queryByRole("heading", { name: "Here I can" })).toBeNull();
    expect(within(p).queryByRole("heading", { name: /Now looking at/ })).toBeNull();

    await go(router, "/plans");
    await go(router, "/estate/nodes/node-a");
    const cards = within(p).getAllByRole("heading", { name: /Now looking at/ });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.textContent).toContain("node-a");
    expect(within(p).getByRole("button", { name: "Which VMs run on node-a?" })).toBeTruthy();

    await go(router, "/estate/vms/9001");
    expect(within(p).queryByRole("heading", { name: /Now looking at/ })).toBeNull();
  });

  it("renders the card, the empty card and the marker from props", () => {
    const pick = vi.fn();
    const sugg = plainSuggestions(suggestionsFor(vm));
    const { unmount } = render(<NowLookingCard view={vm} suggestions={sugg} onPick={pick} />);
    expect(screen.getByRole("heading", { name: /Now looking at.*demo-web/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: sugg[0]?.text as string }));
    expect(pick).toHaveBeenCalledWith(sugg[0]?.text);
    unmount();

    render(<ViewMarker name="demo-web, Backups tab" />);
    expect(screen.getByText("Now looking at:").parentElement?.textContent).toBe(
      "Now looking at: demo-web, Backups tab",
    );
    render(<HereICanCard suggestions={plainSuggestions(["One?"])} onPick={pick} />);
    expect(screen.getByRole("heading", { name: "Here I can" })).toBeTruthy();
  });
});

describe("suggestion slot", () => {
  const base = {
    hasTurns: true,
    card: null as "here" | "now" | null,
    atBottom: true,
    streaming: false,
    suggestions: plainSuggestions(["One?", "Two?"]),
    onPick: () => {},
    onJump: () => {},
  };
  const slot = (c: HTMLElement) => c.querySelector("[data-slot=suggestion-slot]") as HTMLElement;

  it("is absent before the first turn", () => {
    const { container } = render(<SuggestionSlot {...base} hasTurns={false} />);
    expect(slot(container)).toBeNull();
  });

  it("holds the prompts at the end of the conversation", () => {
    const { container } = render(<SuggestionSlot {...base} />);
    expect(slot(container).getAttribute("data-state")).toBe("prompts");
    expect(screen.getByRole("button", { name: "One?" })).toBeTruthy();
  });

  it("holds Jump to the end when scrolled up, and jumps", () => {
    const onJump = vi.fn();
    const { container } = render(<SuggestionSlot {...base} atBottom={false} onJump={onJump} />);
    expect(slot(container).getAttribute("data-state")).toBe("jump");
    fireEvent.click(screen.getByRole("button", { name: "Jump to the end" }));
    expect(onJump).toHaveBeenCalled();
  });

  it("is empty, but keeps its height, while the card is last and in view or an answer streams", () => {
    const a = render(<SuggestionSlot {...base} card="now" />);
    expect(slot(a.container).getAttribute("data-state")).toBe("empty");
    expect(slot(a.container).querySelector("button")).toBeNull();
    a.unmount();
    const b = render(<SuggestionSlot {...base} streaming />);
    expect(slot(b.container).getAttribute("data-state")).toBe("empty");
  });
});

function sse(parts: [string, unknown][]): Response {
  return new Response(wireFrames(parts as never) + DONE_FRAME, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("asking in the panel", () => {
  it("streams in place without leaving the page, keeps the id, and marks the view before a later turn", async () => {
    let turn = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        if ((init?.method ?? "GET") === "GET") return new Response("no", { status: 404 });
        void input;
        turn += 1;
        return sse([
          ["turn", { answerId: `a${turn}`, conversationId: "urn:c:1", turn }],
          ["sources", { searched: ["docs"], timedOut: [], failed: [] }],
          [
            "sentence",
            {
              index: 0,
              text: `Answer ${turn}.`,
              citations: [],
              uncited: false,
              heading: false,
              provenance: null,
            },
          ],
          ["done", { answerId: `a${turn}`, cutOff: false }],
        ]);
      }),
    );
    const { router } = setup("/estate");
    await open();
    await userEvent.type(screen.getByLabelText("Ask the assistant"), "First?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByText(/Answer 1\./)).toBeTruthy());
    expect(router.state.location.pathname).toBe("/estate");
    expect(harness.api.conversationId).toBe("urn:c:1");
    expect(harness.api.turnCount).toBe(1);
    // The slot appears once there is a turn.
    await waitFor(() =>
      expect(document.querySelector("[data-slot=suggestion-slot]")).not.toBeNull(),
    );

    await go(router, "/estate/nodes/node-a");
    expect(screen.getByRole("heading", { name: /Now looking at.*node-a/ })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Ask the assistant"), "Second?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByText(/Answer 2\./)).toBeTruthy());
    expect(screen.queryByRole("heading", { name: /Now looking at/ })).toBeNull();
    expect(document.querySelector("[data-slot=view-marker]")?.textContent).toBe(
      "Now looking at: node-a",
    );
    expect(harness.api.turnCount).toBe(2);
  });
});

describe("new conversation", () => {
  it("clears the panel's conversation and shows Here I can again", async () => {
    setup("/estate");
    await open();
    await act(async () => harness.api.noteAsked("c-1"));
    expect(screen.queryByRole("heading", { name: "Here I can" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    expect(screen.getByRole("heading", { name: "Here I can" })).toBeTruthy();
    expect(harness.api.conversationId).toBeNull();
  });

  it("points Open in Ask at the conversation once it has an id", async () => {
    setup("/estate");
    await open();
    await act(async () => harness.api.noteAsked("urn:c:1"));
    expect(screen.getByRole("link", { name: "Open in Ask" }).getAttribute("href")).toBe(
      "/ask/urn%3Ac%3A1",
    );
  });
});

describe("narrow sheet", () => {
  it("is a full-height sheet with a minimise control and no mode toggle", async () => {
    stubWidth(390);
    setup("/estate");
    await open();
    const p = panel() as HTMLElement;
    expect(p.getAttribute("data-variant")).toBe("sheet");
    expect(within(p).getByRole("button", { name: "Minimise assistant" })).toBeTruthy();
    expect(within(p).queryByRole("button", { name: /Panel mode/ })).toBeNull();
  });

  it("minimises to a bar naming the view, and a tap restores it where it was", async () => {
    stubWidth(390);
    const { router } = setup("/estate");
    await open();
    await act(async () => harness.api.noteAsked("c-1"));
    await userEvent.click(screen.getByRole("button", { name: "Minimise assistant" }));
    expect(panel()).toBeNull();
    const bar = screen.getByRole("button", { name: "Assistant · Estate" });
    await go(router, "/plans");
    expect(screen.getByRole("button", { name: "Assistant · Plans" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Assistant · Plans" }));
    expect(panel()).not.toBeNull();
    expect(screen.queryByRole("button", { name: /^Assistant · / })).toBeNull();
    void bar;
  });

  it("closes fully instead of minimising when the conversation is empty", async () => {
    stubWidth(390);
    setup("/estate");
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Minimise assistant" }));
    expect(panel()).toBeNull();
    expect(screen.queryByRole("button", { name: /^Assistant · / })).toBeNull();
    expect(harness.api.open).toBe(false);
  });

  it("minimises on navigation, with the conversation kept", async () => {
    stubWidth(390);
    const { router } = setup("/estate");
    await open();
    await act(async () => harness.api.noteAsked("c-1"));
    await go(router, "/plans");
    expect(panel()).toBeNull();
    expect(screen.getByRole("button", { name: "Assistant · Plans" })).toBeTruthy();
    expect(harness.api.conversationId).toBe("c-1");
  });
});
