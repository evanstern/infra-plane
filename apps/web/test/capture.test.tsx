// Spec 072 T007, T008: the Capture menu and draft editor of a conversation, its confirmation with
// the entry or the diff, Undo, the abstain action "Open a research item", and the research.open
// evidence body of the inbox.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaptureFlow, resetCaptureOptions } from "../app/components/capture/capture-flow";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { TurnView } from "../app/components/qa-conversation";
import { draftFrom, fieldsOf, missingOf, parseTags } from "../app/lib/capture";
import { PLAN_ITEM } from "./inbox-fixture";
import { applyEvent, newTurn } from "./qa-turn-fixture";

interface Call {
  url: string;
  method: string;
  body: unknown;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stubFetch = (routes: Record<string, (call: Call) => Response>) => {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const call: Call = {
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      if (!url.endsWith("/api/settings/sources")) calls.push(call);
      const handler = routes[`${call.method} ${url}`];
      return handler ? handler(call) : json({ error: { code: "not-found", message: "no" } }, 404);
    }),
  );
  return calls;
};
const inRouter = (ui: React.ReactNode) => {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        element: ui,
        HydrateFallback: () => null,
      },
    ],
    { initialEntries: ["/"] },
  );
  return render(<RouterProvider router={router} />);
};
beforeEach(() => resetCaptureOptions());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CONVERSATION = "urn:infra-plane:conversation:c1";
const ANSWER = "urn:infra-plane:answer:a1";
const OPTIONS = "GET /api/qa/capture";
const DRAFT = `POST /api/qa/conversations/${encodeURIComponent(CONVERSATION)}/capture/draft`;
const SUBMIT = `POST /api/qa/conversations/${encodeURIComponent(CONVERSATION)}/capture`;
const base = `/api/qa/answers/${encodeURIComponent(ANSWER)}/confirmations/c-1`;

const lessonDraft = {
  kind: "lesson",
  title: "Restores take ten minutes",
  body: "Restores take ten minutes.",
  tags: ["restores"],
  sources: [{ ref: "source:docs/restore.md", title: "Restore runbook" }],
};
const pending = {
  id: "c-1",
  operation: "knowledge_capture_lesson",
  summary: 'Write the lesson "Restores take ten minutes per VM" to akashic',
  records: [{ kind: "lesson", id: "new", label: "Restores take ten minutes per VM", state: "new" }],
  reasonRequired: false,
  state: "pending",
  expiresAt: "2099-01-01T00:00:00.000Z",
  reason: null,
  canUndo: false,
  settledAt: null,
  note: "Undo within 15 minutes deletes the entry again.",
  entry: {
    type: "lesson",
    title: "Restores take ten minutes per VM",
    body: "Restores take ten minutes.",
    tags: ["restores"],
    sources: [{ ref: "source:docs/restore.md", title: "Restore runbook" }],
  },
};

describe("the Capture menu", () => {
  it("shows only the configured kinds", async () => {
    stubFetch({ [OPTIONS]: () => json({ kinds: ["lesson"], repos: [] }) });
    inRouter(<CaptureFlow conversationId={CONVERSATION} answerId={ANSWER} />);
    await userEvent.click(await screen.findByRole("button", { name: /Capture/ }));
    expect(await screen.findByRole("menuitem", { name: "Lesson" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Decision" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Runbook change" })).toBeNull();
  });

  it("is absent when nothing is configured, and when the options cannot be read", async () => {
    stubFetch({ [OPTIONS]: () => json({ kinds: [], repos: [] }) });
    const none = inRouter(<CaptureFlow conversationId={CONVERSATION} answerId={ANSWER} />);
    await waitFor(() => expect(none.container.querySelector("[data-slot=capture]")).toBeNull());
    none.unmount();
    resetCaptureOptions();
    stubFetch({});
    const failed = inRouter(<CaptureFlow conversationId={CONVERSATION} answerId={ANSWER} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(failed.container.querySelector("[data-slot=capture]")).toBeNull();
  });
});

describe("capturing a lesson", () => {
  it("drafts, edits, confirms, shows the settled line and Undoes", async () => {
    const calls = stubFetch({
      [OPTIONS]: () => json({ kinds: ["lesson", "decision", "runbook"], repos: ["example/infra"] }),
      [DRAFT]: () => json(lessonDraft),
      [SUBMIT]: () => json({ answerId: ANSWER, confirmation: pending }),
      [`POST ${base}/confirm`]: () =>
        json({
          ...pending,
          state: "confirmed",
          canUndo: true,
          settledAt: "2026-12-09T12:00:00.000Z",
          undoUntil: "2099-01-01T00:00:00.000Z",
          link: { href: "urn:infra-plane:lesson:l1", label: "urn:infra-plane:lesson:l1" },
        }),
      [`POST ${base}/undo`]: () =>
        json({
          ...pending,
          state: "undone",
          canUndo: false,
          settledAt: "2026-12-09T12:01:00.000Z",
        }),
    });
    const { container } = inRouter(<CaptureFlow conversationId={CONVERSATION} answerId={ANSWER} />);
    await userEvent.click(await screen.findByRole("button", { name: /Capture/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Lesson" }));

    const editor = await screen.findByRole("form", { name: /Edit the lesson draft/ });
    const title = within(editor).getByLabelText("Title") as HTMLInputElement;
    expect(title.value).toBe("Restores take ten minutes");
    await userEvent.type(title, " per VM");
    expect(within(editor).getByText("1 source kept as links.")).toBeTruthy();
    await userEvent.click(within(editor).getByRole("button", { name: "Review" }));

    // The confirmation shows the exact entry; nothing is written yet.
    const entry = await waitFor(() => {
      const e = container.querySelector("[data-slot=confirmation-entry]");
      if (!e) throw new Error("no entry");
      return e;
    });
    expect(entry.textContent).toContain("Restores take ten minutes per VM");
    expect(
      calls.find(
        (c) => c.url === "/api/qa/conversations/" + encodeURIComponent(CONVERSATION) + "/capture",
      )?.body,
    ).toMatchObject({
      answerId: ANSWER,
      draft: { kind: "lesson", title: "Restores take ten minutes per VM", tags: ["restores"] },
    });
    expect(calls.some((c) => c.url.endsWith("/confirm"))).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText(/wrote:/);
    expect(container.querySelector("[data-slot=confirmation-urn]")?.textContent).toBe(
      "urn:infra-plane:lesson:l1",
    );
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(/undid:/);
    expect(calls.some((c) => c.url.endsWith("/undo"))).toBe(true);
    // Settled: the menu is offered again.
    expect(screen.getByRole("button", { name: /Capture/ })).toBeTruthy();
  });

  it("writes it yourself when the draft fails, and says why the review was refused", async () => {
    stubFetch({
      [OPTIONS]: () => json({ kinds: ["lesson"], repos: [] }),
      [DRAFT]: () =>
        json({ error: { code: "bad-input", message: "the draft could not be made" } }, 400),
      [SUBMIT]: () =>
        json(
          {
            error: { code: "not-pending", message: "settle or cancel the open confirmation first" },
          },
          409,
        ),
    });
    inRouter(<CaptureFlow conversationId={CONVERSATION} answerId={ANSWER} />);
    await userEvent.click(await screen.findByRole("button", { name: /Capture/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Lesson" }));
    await screen.findByText("the draft could not be made");
    await userEvent.click(screen.getByRole("button", { name: "Write it yourself" }));
    const editor = await screen.findByRole("form", { name: /Edit the lesson draft/ });
    const review = within(editor).getByRole("button", { name: "Review" }) as HTMLButtonElement;
    expect(review.disabled).toBe(true);
    await userEvent.type(within(editor).getByLabelText("Title"), "By hand");
    await userEvent.click(review);
    await screen.findByText("settle or cancel the open confirmation first");
  });
});

describe("capturing a runbook change", () => {
  it("picks the repository and file, edits the drafted content, and shows the diff", async () => {
    const draft = {
      kind: "runbook",
      repo: "example/infra",
      base: "main",
      path: "runbooks/a.md",
      title: "Note the restore time",
      body: "Restores take ten minutes.",
      content: "# A\n\nRestores take ten minutes.\n",
      current: "# A\n",
    };
    const diffView = {
      id: "c-2",
      operation: "forge_open_runbook_change",
      summary: "Open a draft pull request against example/infra (main) that changes runbooks/a.md?",
      records: [{ kind: "pull-request", id: "example/infra#new", label: "Note", state: "draft" }],
      reasonRequired: false,
      state: "pending",
      expiresAt: "2099-01-01T00:00:00.000Z",
      reason: null,
      canUndo: false,
      settledAt: null,
      note: "A draft pull request is opened. Undo is not offered: to withdraw it, close the pull request on the forge.",
      diff: {
        left: { label: "main", handle: "left", asOf: "2026-12-09T12:00:00.000Z" },
        right: { label: "proposed", handle: "right", asOf: "2026-12-09T12:00:00.000Z" },
        lines: [
          {
            sign: "+",
            key: "3",
            value: "Restores take ten minutes.",
            text: "+ Restores take ten minutes.",
          },
        ],
        unchanged: 1,
      },
    };
    const calls = stubFetch({
      [OPTIONS]: () => json({ kinds: ["runbook"], repos: ["example/infra", "example/other"] }),
      [DRAFT]: () => json(draft),
      [SUBMIT]: () => json({ answerId: ANSWER, confirmation: diffView }),
      [`POST /api/qa/answers/${encodeURIComponent(ANSWER)}/confirmations/c-2/confirm`]: () =>
        json({
          ...diffView,
          state: "confirmed",
          settledAt: "2026-12-09T12:00:00.000Z",
          link: {
            href: "https://forge.example.internal/example/infra/pull/1",
            label: "Pull request #1",
          },
        }),
    });
    const { container } = inRouter(<CaptureFlow conversationId={CONVERSATION} answerId={ANSWER} />);
    await userEvent.click(await screen.findByRole("button", { name: /Capture/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Runbook change" }));
    const picker = await screen.findByRole("form", { name: "Choose the runbook file" });
    expect(
      within(picker)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["example/infra", "example/other"]);
    const draftButton = within(picker).getByRole("button", {
      name: "Draft the change",
    }) as HTMLButtonElement;
    expect(draftButton.disabled).toBe(true);
    await userEvent.type(within(picker).getByLabelText("File path"), "runbooks/a.md");
    await userEvent.click(draftButton);
    expect(calls.find((c) => c.url.endsWith("/capture/draft"))?.body).toEqual({
      kind: "runbook",
      repo: "example/infra",
      path: "runbooks/a.md",
    });
    const editor = await screen.findByRole("form", { name: /Edit the runbook change draft/ });
    expect(within(editor).getByText(/replaces the file as it is now/)).toBeTruthy();
    expect(
      (within(editor).getByLabelText("New content of the file") as HTMLTextAreaElement).value,
    ).toContain("ten minutes");
    await userEvent.click(within(editor).getByRole("button", { name: "Review" }));
    await waitFor(() =>
      expect(container.querySelector("[data-slot=confirmation-diff]")).toBeTruthy(),
    );
    expect(screen.getByText(/close the pull request on the forge/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const link = await waitFor(() => {
      const a = container.querySelector("a[data-slot=confirmation-link]");
      if (!a) throw new Error("no link");
      return a;
    });
    expect(link.getAttribute("href")).toBe("https://forge.example.internal/example/infra/pull/1");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("the draft helpers", () => {
  it("parses tags, and carries sources through an edit", () => {
    expect(parseTags("Relay, restart  relay,, TLS")).toEqual(["relay", "restart", "tls"]);
    const draft = lessonDraft as Parameters<typeof fieldsOf>[0];
    const fields = { ...fieldsOf(draft), title: " New ", tags: "a, b" };
    expect(draftFrom(draft, fields)).toMatchObject({
      title: "New",
      tags: ["a", "b"],
      sources: lessonDraft.sources,
    });
    expect(missingOf(draft, { ...fields, title: " " })).toBe("Give it a title.");
  });
});

describe("an abstained answer", () => {
  const abstained = () => {
    let t = newTurn("k", "What is the zebra migration plan?");
    t = applyEvent(t, {
      type: "turn",
      data: { answerId: ANSWER, conversationId: CONVERSATION, turn: 1 },
    });
    t = applyEvent(t, {
      type: "abstain",
      data: { reason: "no-hits", searched: ["docs"], retract: false },
    });
    return applyEvent(t, { type: "done", data: { answerId: ANSWER, cutOff: false } });
  };
  const RESEARCH = `POST /api/qa/answers/${encodeURIComponent(ANSWER)}/research`;

  it("opens a research item and links the inbox", async () => {
    const calls = stubFetch({
      [RESEARCH]: () => json({ itemId: "research.open:r1", href: "/inbox/research.open%3Ar1" }),
    });
    inRouter(<TurnView turn={abstained()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Open a research item" }));
    const link = await screen.findByRole("link", { name: "See it in the inbox" });
    expect(link.getAttribute("href")).toBe("/inbox/research.open%3Ar1");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Open a research item" })).toBeNull();
  });

  it("says why when it cannot be opened, and can be tried again", async () => {
    stubFetch({
      [RESEARCH]: () =>
        json({ error: { code: "forbidden", message: "only the operator who asked" } }, 403),
    });
    inRouter(<TurnView turn={abstained()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Open a research item" }));
    await screen.findByText("only the operator who asked");
    expect(screen.getByRole("button", { name: "Open a research item" })).toBeTruthy();
  });

  it("is not offered on an answered turn", () => {
    let t = newTurn("k", "Q?");
    t = applyEvent(t, {
      type: "turn",
      data: { answerId: ANSWER, conversationId: CONVERSATION, turn: 1 },
    });
    const { container } = inRouter(<TurnView turn={t} />);
    expect(container.querySelector("[data-slot=open-research]")).toBeNull();
  });
});

describe("the research.open evidence body", () => {
  const item = {
    ...PLAN_ITEM,
    id: "research.open:urn:infra-plane:research:r1",
    kind: "research.open",
    entity: {
      kind: "conversation",
      id: CONVERSATION,
      name: "What is the zebra migration plan?",
      href: `/ask/${encodeURIComponent(CONVERSATION)}`,
    },
    evidence: [
      { fact: "Asked: What is the zebra migration plan?", source: "ask", at: null, stale: false },
      { fact: "Sources searched: docs, history", source: "ask", at: null, stale: false },
      { fact: "Abstained: no-hits", source: "ask", at: null, stale: false },
    ],
  } as unknown as typeof PLAN_ITEM;

  it("is registered and shows the question, the sources, the reason and the way back", async () => {
    const Body = evidenceBodyFor("research.open");
    if (!Body) throw new Error("no body");
    const { container } = inRouter(<Body item={item} />);
    await screen.findByRole("list", { name: "Sources searched" });
    const body = container.querySelector("[data-slot=research-open]");
    expect(body?.textContent).toContain("What is the zebra migration plan?");
    const list = within(screen.getByRole("list", { name: "Sources searched" }));
    expect(list.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["docs", "history"]);
    expect(body?.textContent).toContain("No source supports an answer to this question.");
    expect(screen.getByRole("link", { name: "Open the conversation" }).getAttribute("href")).toBe(
      `/ask/${encodeURIComponent(CONVERSATION)}`,
    );
  });
});
