// Spec 177 T008: the weekly retrospective review page and the Settings "Run now". Over a stateful
// fake of /api/retrospective so the real client parses contract-shaped responses.
import type { RetroProposalView, RetroRunView } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RetrospectiveSection } from "../app/components/settings/retrospective-section";
import * as RetroRoute from "../app/routes/retrospective.$id";
import { renderSection } from "./settings-harness";

afterEach(cleanup);
beforeEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const proposal = (over: Partial<RetroProposalView>): RetroProposalView => ({
  id: "p1",
  key: "gap:backups",
  minerId: "knowledge-gap",
  kind: "knowledge-gap",
  title: "Backups were asked about four times",
  body: "Four questions about backup windows went unanswered.",
  wording: "template",
  tainted: false,
  taintReasons: [],
  evidence: [
    { seq: 12, hash: "aa" },
    { seq: 15, hash: "bb" },
  ],
  facts: { questions: 4 },
  action: { kind: "research-item" },
  state: "open",
  decidedAt: null,
  decidedBy: null,
  evidenceAtDecision: null,
  resultId: null,
  ...over,
});

const RUN: RetroRunView = {
  id: "retro-1",
  trigger: "manual",
  miners: ["knowledge-gap"],
  state: "complete",
  reason: null,
  windowFrom: "2026-12-10T00:00:00.000Z",
  windowTo: "2026-12-17T00:00:00.000Z",
  rowsRead: 120,
  found: 2,
  deduped: 0,
  capped: 0,
  proposals: [
    proposal({}),
    proposal({
      id: "p2",
      key: "eval:x",
      kind: "eval-case",
      title: "A failed answer about DNS",
      body: "The answer cited a stale page.",
      tainted: true,
      taintReasons: ["an evidence row was in a tainted turn"],
      action: { kind: "eval-case-draft" },
      evidence: [{ seq: 30, hash: "cc" }],
    }),
  ],
};

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function fakeApi(over: { run?: RetroRunView; runNow?: Response } = {}) {
  let run = over.run ?? RUN;
  const calls: Call[] = [];
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    if (path === "/api/retrospective/runs/retro-1" && method === "GET") return json(run);
    if (path === "/api/retrospective/run" && method === "POST") {
      return over.runNow ?? json({ state: "complete", run }, 201);
    }
    const d = /^\/api\/retrospective\/runs\/retro-1\/proposals\/(p\d)\/(accept|dismiss)$/.exec(
      path,
    );
    if (d && method === "POST") {
      const found = run.proposals.find((p) => p.id === d[1]);
      if (!found) return json({ error: { code: "not-found", message: "no" } }, 404);
      if (d[2] === "accept" && found.tainted && body?.opened !== true) {
        return json(
          { error: { code: "retro.needs_review", message: "This proposal needs your review." } },
          409,
        );
      }
      const next = {
        ...found,
        state: d[2] === "accept" ? "accepted" : "dismissed",
        resultId:
          d[2] === "accept" &&
          (found.action.kind === "lesson-draft" || found.action.kind === "runbook-draft")
            ? "conv-1"
            : null,
      } as const;
      run = { ...run, proposals: run.proposals.map((p) => (p.id === found.id ? next : p)) };
      return json({ run, proposal: next });
    }
    return new Response("no", { status: 404 });
  });
  return { calls, fetch: f as unknown as typeof fetch };
}

function withLoaderData(Page: unknown): React.ComponentType {
  const Component = Page as React.ComponentType<{ loaderData: unknown }>;
  return function Wrapped() {
    return <Component loaderData={useLoaderData()} />;
  };
}

function mount(api: ReturnType<typeof fakeApi>) {
  vi.stubGlobal("fetch", api.fetch);
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "retrospective/:id",
            Component: withLoaderData(RetroRoute.default),
            loader: RetroRoute.clientLoader as never,
          },
          { path: "audit", element: <p>Audit page</p> },
        ],
      },
    ],
    { initialEntries: ["/retrospective/retro-1"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const card = async (title: string) => {
  const h = await screen.findByRole("heading", { level: 2, name: title });
  return h.closest("article") as HTMLElement;
};

describe("the review page", () => {
  it("lists each proposal with its kind, wording and evidence links", async () => {
    mount(fakeApi());
    expect(
      await screen.findByRole("heading", { level: 1, name: "Weekly retrospective" }),
    ).toBeTruthy();
    expect(
      (await screen.findByText(/Read 120 audit rows; 2 proposals, 2 still open/)).textContent,
    ).toBeTruthy();
    const c = await card("Backups were asked about four times");
    expect(within(c).getByText("Knowledge gap")).toBeTruthy();
    expect(within(c).getByText(/Four questions about backup windows/)).toBeTruthy();
    expect(within(c).getByRole("link", { name: "#12" }).getAttribute("href")).toBe("/audit?seq=12");
    expect(within(c).getByRole("link", { name: "#15" }).getAttribute("href")).toBe("/audit?seq=15");
    expect(within(c).queryByText("Needs your review")).toBeNull();
  });

  it("accepts an untainted proposal in one click, without the opened flag", async () => {
    const api = fakeApi();
    mount(api);
    const c = await card("Backups were asked about four times");
    await userEvent.click(within(c).getByRole("button", { name: "Accept" }));
    expect(await within(c).findByText("Accepted")).toBeTruthy();
    const post = api.calls.find((x) => x.path.endsWith("/p1/accept"));
    expect(post?.body).toEqual({ opened: false });
    expect(within(c).queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("dismisses a proposal", async () => {
    const api = fakeApi();
    mount(api);
    const c = await card("Backups were asked about four times");
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    expect(await within(c).findByText("Dismissed")).toBeTruthy();
    expect(api.calls.some((x) => x.path.endsWith("/p1/dismiss"))).toBe(true);
  });

  it("hides one-click Accept and the wording of a tainted proposal until the preview is opened (SC4)", async () => {
    const api = fakeApi();
    mount(api);
    const c = await card("A failed answer about DNS");
    expect(within(c).getByText("Needs your review")).toBeTruthy();
    expect(within(c).queryByRole("button", { name: "Accept" })).toBeNull();
    expect(within(c).queryByText(/stale page/)).toBeNull();
    await userEvent.click(within(c).getByRole("button", { name: "Open preview" }));
    expect(await within(c).findByText(/stale page/)).toBeTruthy();
    await userEvent.click(await within(c).findByRole("button", { name: "Accept" }));
    expect(await within(c).findByText("Accepted")).toBeTruthy();
    const post = api.calls.find((x) => x.path.endsWith("/p2/accept"));
    expect(post?.body).toEqual({ opened: true });
  });

  it("accepting a lesson proposal links to the lesson review instead of writing it (spec 182)", async () => {
    const lesson = proposal({
      id: "p3",
      key: "lessons:abc",
      minerId: "lessons",
      kind: "lesson",
      title: "Write down that vm_restart resolves HighLoad on a vm",
      body: "When HighLoad fires on vm, vm_restart resolved it 3 times (median 5 min).",
      action: { kind: "lesson-draft" },
    });
    const api = fakeApi({ run: { ...RUN, proposals: [lesson] } });
    mount(api);
    const c = await card("Write down that vm_restart resolves HighLoad on a vm");
    expect(within(c).getByText("Lesson")).toBeTruthy();
    expect(within(c).getByText(/Accepting opens the lesson review, prefilled/)).toBeTruthy();
    await userEvent.click(within(c).getByRole("button", { name: "Accept" }));
    const link = await within(c).findByRole("link", { name: "Review the lesson" });
    expect(link.getAttribute("href")).toBe("/ask/conv-1");
    expect(await within(c).findByText("Accepted")).toBeTruthy();
  });

  it("accepting a runbook proposal links to the runbook change review, opening no pull request (spec 183)", async () => {
    const draft = proposal({
      id: "p4",
      key: "runbook-drafts:abc",
      minerId: "runbook-drafts",
      kind: "runbook-draft",
      title: "Draft a runbook for vm_snapshot, vm_restart, vm_resize",
      body: "3 sessions ran these by hand.",
      action: { kind: "runbook-draft" },
    });
    const api = fakeApi({ run: { ...RUN, proposals: [draft] } });
    mount(api);
    const c = await card("Draft a runbook for vm_snapshot, vm_restart, vm_resize");
    expect(within(c).getByText("Runbook draft")).toBeTruthy();
    expect(within(c).getByText(/No pull request opens until you confirm it there/)).toBeTruthy();
    await userEvent.click(within(c).getByRole("button", { name: "Accept" }));
    const link = await within(c).findByRole("link", { name: "Review the runbook change" });
    expect(link.getAttribute("href")).toBe("/ask/conv-1");
  });

  it("shows a policy hint with its explanation and a copyable Cedar snippet; accepting says Noted (spec 184)", async () => {
    const cedar =
      '@id("hint-permit-1")\npermit (\n  principal == AgentKey::"demo-agent",\n  action == Action::"tool:plan_change",\n  resource == Resource::"vm:900"\n);';
    const hint = proposal({
      id: "p5",
      key: "policy-hints:abc",
      minerId: "policy-hints",
      kind: "policy-hint",
      title: "Missing permit? AgentKey::demo-agent denied tool:plan_change on vm:900",
      body: "denied 5 times",
      action: {
        kind: "policy-hint",
        hint: "missing-permit",
        cedar,
        explanation: "No policy permitted it. Nothing was applied.",
      },
    });
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const api = fakeApi({ run: { ...RUN, proposals: [hint] } });
    mount(api);
    const c = await card("Missing permit? AgentKey::demo-agent denied tool:plan_change on vm:900");
    expect(within(c).getByText("Policy hint")).toBeTruthy();
    expect(await within(c).findByText(/No policy permitted it/)).toBeTruthy();
    const block = await within(c).findByLabelText("Cedar snippet");
    expect(block.textContent).toContain("permit (");
    expect(block.textContent).toContain('Resource::"vm:900"');
    await userEvent.click(within(c).getByRole("button", { name: "Copy snippet" }));
    expect(writeText).toHaveBeenCalledWith(cedar);
    expect(await within(c).findByRole("button", { name: "Copied" })).toBeTruthy();
    await userEvent.click(within(c).getByRole("button", { name: "Accept" }));
    expect(await within(c).findByText("Noted")).toBeTruthy();
    expect(within(c).queryByRole("link", { name: /Review the/ })).toBeNull();
  });

  it("a hint with no snippet shows its text only", async () => {
    const hint = proposal({
      id: "p6",
      key: "policy-hints:def",
      minerId: "policy-hints",
      kind: "policy-hint",
      title: "Blocked by forbid demo-forbid",
      body: "denied 5 times",
      action: {
        kind: "policy-hint",
        hint: "missing-permit",
        cedar: "",
        explanation: "A forbid wins.",
      },
    });
    mount(fakeApi({ run: { ...RUN, proposals: [hint] } }));
    const c = await card("Blocked by forbid demo-forbid");
    expect(await within(c).findByText("A forbid wins.")).toBeTruthy();
    expect(within(c).queryByLabelText("Cedar snippet")).toBeNull();
  });

  it("says why a stopped run proposed nothing", async () => {
    mount(
      fakeApi({
        run: {
          ...RUN,
          state: "stopped",
          reason: "The audit chain broke at row 40.",
          proposals: [],
        },
      }),
    );
    expect(await screen.findByText("The audit chain broke at row 40.")).toBeTruthy();
  });
});

describe("a memory-note proposal (spec 185)", () => {
  const NOTE_ID = "01JZ0000000000000000000000";
  const note = (over: Partial<RetroProposalView> = {}) =>
    proposal({
      id: "p7",
      key: "memory:abc",
      minerId: "memory",
      kind: "memory-note",
      title: "Usual input: vm_start node is demo-node",
      body: "When running vm_start, node is demo-node (4 of 4 runs).",
      action: { kind: "memory-note", title: "t", body: "b", tags: ["retro"] },
      resultId: NOTE_ID,
      ...over,
    });

  /** A fake whose accept and dismiss behave as the note's accept and drop, with an Undo token. */
  const memoryApi = (p: RetroProposalView) => {
    let run: RetroRunView = { ...RUN, proposals: [p] };
    const calls: Call[] = [];
    const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body });
      if (path === "/api/retrospective/runs/retro-1" && method === "GET") return json(run);
      const d = /proposals\/p7\/(accept|dismiss)$/.exec(path);
      if (d && method === "POST") {
        const next = {
          ...p,
          state: d[1] === "accept" ? "accepted" : "dismissed",
        } as RetroProposalView;
        run = { ...run, proposals: [next] };
        return json({
          run,
          proposal: next,
          undo: { token: "tok-9", until: "2026-12-17T10:15:00.000Z" },
        });
      }
      if (path === `/api/memory/notes/${NOTE_ID}/undo` && method === "POST") {
        run = { ...run, proposals: [p] };
        return json({
          id: NOTE_ID,
          state: "pending",
          title: p.title,
          body: p.body,
          tags: ["retro"],
          createdAt: "2026-12-17T10:00:00.000Z",
          expiresAt: null,
          provenance: {
            proposer: { kind: "miner", id: "memory" },
            auditSeqs: [],
            tainted: false,
            verdicts: [],
          },
          version: 3,
        });
      }
      return new Response("no", { status: 404 });
    });
    return { calls, fetch: f as unknown as typeof fetch };
  };

  it("Accept shows the exact note and asks once, then offers the note's Undo", async () => {
    const api = memoryApi(note());
    mount(api);
    const c = await card("Usual input: vm_start node is demo-node");
    expect(within(c).getByText("Memory note")).toBeTruthy();
    await userEvent.click(within(c).getByRole("button", { name: "Accept" }));
    expect(api.calls.some((x) => x.path.endsWith("/accept"))).toBe(false);
    const confirm = await within(c).findByRole("group", { name: "Confirm accept" });
    expect(confirm.textContent).toContain("When running vm_start, node is demo-node");
    await userEvent.click(within(c).getByRole("button", { name: "Confirm accept" }));
    expect(await within(c).findByText("Accepted")).toBeTruthy();
    expect(api.calls.find((x) => x.path.endsWith("/accept"))?.body).toEqual({ opened: false });
    await userEvent.click(within(c).getByRole("button", { name: "Undo" }));
    expect(api.calls.some((x) => x.path === `/api/memory/notes/${NOTE_ID}/undo`)).toBe(true);
    expect(await within(c).findByRole("button", { name: "Accept" })).toBeTruthy();
  });

  it("Dismiss is the note's Drop and can be undone", async () => {
    const api = memoryApi(note());
    mount(api);
    const c = await card("Usual input: vm_start node is demo-node");
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    expect(await within(c).findByText("Dismissed")).toBeTruthy();
    expect(within(c).getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("a tainted note needs Open before Accept; a blocked one has no Accept at all", async () => {
    mount(memoryApi(note({ tainted: true, taintReasons: ["flagged"] })));
    const c = await card("Usual input: vm_start node is demo-node");
    expect(within(c).queryByRole("button", { name: "Accept" })).toBeNull();
    await userEvent.click(within(c).getByRole("button", { name: "Open preview" }));
    expect(within(c).getByRole("button", { name: "Accept" })).toBeTruthy();
    cleanup();
    mount(memoryApi(note({ tainted: true, blocked: true })));
    const b = await card("Usual input: vm_start node is demo-node");
    expect(within(b).getByText(/Blocked by the guard/)).toBeTruthy();
    expect(within(b).queryByRole("button", { name: "Accept" })).toBeNull();
    expect(within(b).queryByRole("button", { name: "Open preview" })).toBeNull();
    expect(within(b).getByRole("button", { name: "Dismiss" })).toBeTruthy();
  });
});

describe("Settings > Weekly retrospective", () => {
  it("runs now and links to the review page", async () => {
    const api = fakeApi();
    vi.stubGlobal("fetch", api.fetch);
    await renderSection("retrospective", <RetrospectiveSection csrf="tok-1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Run now" }));
    const link = await screen.findByRole("link", { name: "Open the review" });
    expect(link.getAttribute("href")).toBe("/retrospective/retro-1");
    expect(await screen.findByText(/Done: 2 proposals/)).toBeTruthy();
    expect(api.calls.find((c) => c.path === "/api/retrospective/run")?.method).toBe("POST");
  });

  it("shows the refusal when the retrospective is off", async () => {
    const api = fakeApi({
      runNow: json(
        { error: { code: "unsupported", message: "the weekly retrospective is off" } },
        400,
      ),
    });
    vi.stubGlobal("fetch", api.fetch);
    await renderSection("retrospective", <RetrospectiveSection csrf="tok-1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Run now" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "the weekly retrospective is off",
    );
  });
});
