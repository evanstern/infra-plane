// Spec 052, T009 and T010: the Agents page, the run page, Settings > Agent runtimes, "Check this
// VM" and the run.waiting evidence body, over a stateful fake of the Agents API so the real client
// parses contract-shaped responses.
import type { RunEventView, RunView } from "@infra-plane/contracts";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentRuntimesSettings } from "../app/components/agents/agent-runtimes";
import { CheckVmCard } from "../app/components/agents/check-vm";
import { RunWaitingEvidence } from "../app/components/inbox/run-waiting-evidence";
import { checkVmTask, runTimeline, toolCallsText, waitingNotice } from "../app/lib/agents";
import * as AgentsRoute from "../app/routes/agents";
import * as RunRoute from "../app/routes/agents.runs.$id";

afterEach(cleanup);

const at = (s: number) => new Date(Date.UTC(2026, 11, 11, 10, 0, s)).toISOString();

const ev = (seq: number, e: Record<string, unknown>): RunEventView =>
  ({ seq, at: at(seq), ...e }) as RunEventView;

const EVENTS: RunEventView[] = [
  ev(1, { type: "status", state: "working" }),
  ev(2, { type: "message", text: "Reading the state of the target." }),
  ev(3, { type: "tool.started", name: "get_vm", arguments: { vmid: 9001 } }),
  ev(4, {
    type: "tool.completed",
    name: "get_vm",
    arguments: { vmid: 9001 },
    summary: "state read",
  }),
  ev(5, { type: "plan.proposed", planId: "plan-example-1" }),
  ev(6, { type: "status", state: "input-required" }),
];

const RUN: RunView = {
  id: "run-1",
  runtimeId: "rt-1",
  runtimeName: "demo-agent",
  externalRef: "fake-run-1",
  task: "Check VM vm-example-01 (vmid 9001). Propose a plan only if a change is needed.",
  contextIds: ["vm:9001"],
  kind: "check",
  subject: null,
  hypotheses: [],
  runbooks: [],
  state: "input-required",
  startedBy: { kind: "operator", subject: "op-1", issuer: "https://issuer.example.internal" },
  planIds: ["plan-example-1"],
  waitingOnPlanId: "plan-example-1",
  toolCalls: 1,
  events: EVENTS,
  eventsDropped: 0,
  result: null,
  createdAt: at(0),
  updatedAt: at(6),
  finishedAt: null,
};

interface RuntimeRow {
  id: string;
  name: string;
  kind: string;
  role: string;
  baseUrl: string | null;
  apiKeyEnv: string | null;
  keyId: string;
  keyPrefix: string;
  createdAt: string;
  revokedAt: string | null;
  capabilities?: { stream: boolean; cancel: boolean; resume: boolean } | null;
}

const RUNTIME: RuntimeRow = {
  id: "rt-1",
  name: "demo-agent",
  kind: "fake",
  role: "general",
  baseUrl: null,
  apiKeyEnv: null,
  keyId: "key-1",
  keyPrefix: "ipk_abc",
  createdAt: at(0),
  revokedAt: null,
};

const PLAN_DETAIL_404 = new Response("no", { status: 404 });

interface Api {
  runs: RunView[];
  runtimes: RuntimeRow[];
  calls: { method: string; path: string; body: unknown }[];
  /** What GET .../pull-requests answers for any run (spec 117). */
  pullRequests?: {
    title: string;
    repo: string;
    kind: string;
    number: number;
    url: string;
    at: string;
  }[];
  /** What POST .../check answers. */
  check?: { ok: boolean; status: string; detail: string };
}

function fakeApi(over: Partial<Api> = {}): Api & { fetch: typeof fetch } {
  const api: Api = { runs: [RUN], runtimes: [RUNTIME], calls: [], ...over };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    api.calls.push({ method, path, body });
    if (path === "/api/agents/runs" && method === "GET") {
      return json({ runs: api.runs.map(({ events: _e, ...r }) => r), nextCursor: null });
    }
    if (path === "/api/agents/runs" && method === "POST") {
      const run = { ...RUN, id: "run-new", state: "submitted", events: [], planIds: [] };
      api.runs = [run as RunView, ...api.runs];
      return json(run, 201);
    }
    if (/^\/api\/agents\/runs\/[^/]+\/pull-requests$/.test(path)) {
      return json({ pullRequests: api.pullRequests ?? [] });
    }
    const one = /^\/api\/agents\/runs\/([^/]+)(\/cancel)?$/.exec(path);
    if (one) {
      const run = api.runs.find((r) => r.id === one[1]);
      if (!run) return json({ error: { code: "not-found", message: "no such run" } }, 404);
      if (one[2]) {
        const canceled = { ...run, state: "canceled" as const, waitingOnPlanId: null };
        api.runs = api.runs.map((r) => (r.id === run.id ? canceled : r));
        return json(canceled);
      }
      return json(run);
    }
    if (path === "/api/agents/runtimes" && method === "GET") {
      return json({ runtimes: api.runtimes, kinds: ["fake", "hermes"] });
    }
    if (path === "/api/agents/runtimes" && method === "POST") {
      const added = {
        ...RUNTIME,
        id: "rt-2",
        name: body.name,
        kind: body.kind,
        apiKeyEnv: body.apiKeyEnv ?? null,
        baseUrl: body.baseUrl ?? null,
      };
      api.runtimes = [...api.runtimes, added];
      return json(
        {
          runtime: added,
          secret: "ipk_secret_value",
          mcpUrl: "https://infra.example.internal/mcp",
        },
        201,
      );
    }
    if (/^\/api\/agents\/runtimes\/[^/]+\/check$/.test(path) && method === "POST") {
      return json(api.check ?? { ok: true, status: "Reachable", detail: "the runtime answered" });
    }
    const revoke = /^\/api\/agents\/runtimes\/([^/]+)\/revoke$/.exec(path);
    if (revoke) {
      api.runtimes = api.runtimes.map((r) => (r.id === revoke[1] ? { ...r, revokedAt: at(9) } : r));
      return json({ runtime: api.runtimes.find((r) => r.id === revoke[1]) });
    }
    if (path.startsWith("/api/plans/")) return PLAN_DETAIL_404.clone();
    return new Response("no", { status: 404 });
  });
  return Object.assign(api, { fetch: f as unknown as typeof fetch });
}

function withLoaderData(Page: unknown): React.ComponentType {
  const Component = Page as React.ComponentType<{ loaderData: unknown }>;
  return function Wrapped() {
    return <Component loaderData={useLoaderData()} />;
  };
}

function mount(path: string, api: ReturnType<typeof fakeApi>) {
  vi.stubGlobal("fetch", api.fetch);
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "agents",
            Component: withLoaderData(AgentsRoute.default),
            loader: AgentsRoute.clientLoader,
          },
          {
            path: "agents/runs/:id",
            Component: withLoaderData(RunRoute.default),
            loader: RunRoute.clientLoader as never,
          },
          { path: "plans/:id", element: <p>Plan page</p> },
          { path: "settings", element: <p>Settings page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("run helpers", () => {
  it("folds a tool's start and completion into one row, in event order", () => {
    const items = runTimeline(EVENTS);
    expect(items.map((i) => i.kind)).toEqual(["status", "message", "tool", "plan", "status"]);
    const tool = items.find((i) => i.kind === "tool");
    expect(tool && tool.kind === "tool" && tool.call).toMatchObject({
      name: "get_vm",
      summary: "state read",
    });
  });

  it("keeps a call still running without a summary, and a completion whose start was dropped", () => {
    const running = runTimeline([
      ev(1, { type: "tool.started", name: "list_backups", arguments: {} }),
    ]);
    expect(running[0]).toMatchObject({ kind: "tool", call: { summary: null } });
    const orphan = runTimeline([
      ev(9, { type: "tool.completed", name: "get_vm", arguments: {}, summary: "ok" }),
    ]);
    expect(orphan[0]).toMatchObject({ kind: "tool", call: { summary: "ok" } });
  });

  it("says what a paused run waits on, and nothing for any other state", () => {
    expect(waitingNotice({ state: "input-required", waitingOnPlanId: "p" })).toMatch(/plan/);
    expect(waitingNotice({ state: "input-required", waitingOnPlanId: null })).toMatch(/input/);
    expect(waitingNotice({ state: "working", waitingOnPlanId: null })).toBeNull();
  });

  it("asks the agent to read and to plan only when a change is needed, about the VM", () => {
    const task = checkVmTask({ vmid: 9001, name: "vm-example-01" });
    expect(task).toContain("vm-example-01");
    expect(task).toMatch(/snapshots/);
    expect(task).toMatch(/backups/);
    expect(task).toMatch(/timeline/);
    // The demo's scripted agent proposes when the task text has the word "plan".
    expect(task).toMatch(/\bplan\b/i);
    expect(toolCallsText(1)).toBe("1 tool call");
    expect(toolCallsText(3)).toBe("3 tool calls");
  });
});

describe("Automation page", () => {
  it("lists runs with the Run pill, the agent, what was asked and the tool call count", async () => {
    mount("/agents", fakeApi());
    const table = await screen.findByRole("table", { name: "Runs" });
    const row = within(table).getAllByRole("row")[1] as HTMLElement;
    expect(row.querySelector("[data-slot=status-badge]")?.textContent).toBe("input required");
    expect(row.querySelector("[data-slot=actor-tag]")?.textContent).toContain("demo-agent");
    expect(
      within(row)
        .getByRole("link", { name: /Check VM vm-example-01/ })
        .getAttribute("href"),
    ).toBe("/agents/runs/run-1");
    expect(within(row).getByText("1 tool call")).toBeTruthy();
  });

  it("puts Runs before Schedules and keeps Runs when the schedules API fails", async () => {
    mount("/agents", fakeApi());
    const runs = await screen.findByRole("heading", { level: 2, name: "Runs" });
    const schedules = screen.getByRole("heading", { level: 2, name: "Schedules" });
    expect(runs.compareDocumentPosition(schedules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/Schedules could not be loaded/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Check VM vm-example-01/ })).toBeTruthy();
  });

  it("says there are no runs and points to the VM page, or to Settings without a runtime", async () => {
    mount("/agents", fakeApi({ runs: [] }));
    expect(await screen.findByText("No agent runs yet.")).toBeTruthy();
    expect(screen.getByText(/Check this VM/)).toBeTruthy();
    cleanup();
    mount("/agents", fakeApi({ runs: [], runtimes: [] }));
    await screen.findByText("No agent runs yet.");
    expect(screen.getByRole("link", { name: "Add one in Settings" }).getAttribute("href")).toBe(
      "/settings",
    );
  });
});

describe("run page", () => {
  it("lists the pull requests the run opened, linked to the forge, and shows no section when none (spec 117 D10)", async () => {
    mount(
      "/agents/runs/run-1",
      fakeApi({
        pullRequests: [
          {
            title: "Pin the relay image",
            repo: "demo/infra",
            kind: "repin",
            number: 7,
            url: "https://forge.example.internal/demo/infra/pull/7",
            at: at(8),
          },
        ],
      }),
    );
    const list = await screen.findByRole("list", { name: "Pull requests" });
    expect(screen.getByRole("heading", { name: "Pull requests", level: 2 })).toBeTruthy();
    const link = within(list).getByRole("link", { name: "Pin the relay image" });
    expect(link.getAttribute("href")).toBe("https://forge.example.internal/demo/infra/pull/7");
    expect(list.textContent).toContain("demo/infra");
    expect(list.textContent).toContain("repin");
    cleanup();
    mount("/agents/runs/run-1", fakeApi());
    await screen.findByRole("heading", { name: "Agent run", level: 1 });
    expect(screen.queryByRole("heading", { name: "Pull requests" })).toBeNull();
  });

  it("shows the question, the pill, the tool row, the plan link and the waiting notice", async () => {
    mount("/agents/runs/run-1", fakeApi());
    await screen.findByRole("heading", { name: "Agent run", level: 1 });
    expect(screen.getByText(/Propose a plan only if a change is needed/)).toBeTruthy();
    expect(document.querySelector("header [data-slot=status-badge]")?.textContent).toBe(
      "input required",
    );
    const events = screen.getByRole("list", { name: "Run events" });
    const toolRow = events.querySelector("[data-slot=tool-row]");
    expect(toolRow?.textContent).toContain("get_vm");
    expect(toolRow?.textContent).toContain("state read");
    expect(within(events).getByText("Reading the state of the target.")).toBeTruthy();
    const notice = screen.getByRole("status");
    expect(notice.textContent).toMatch(/waits on approval of the plan/);
    expect(within(notice).getByRole("link", { name: "Review the plan" }).getAttribute("href")).toBe(
      "/plans/plan-example-1",
    );
    expect(screen.getAllByRole("link", { name: "Open the plan" })[0]?.getAttribute("href")).toBe(
      "/plans/plan-example-1",
    );
  });

  it("cancels a run that is not finished", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/agents/runs/run-1", api);
    await user.click(await screen.findByRole("button", { name: "Cancel run" }));
    await waitFor(() =>
      expect(document.querySelector("header [data-slot=status-badge]")?.textContent).toBe(
        "canceled",
      ),
    );
    expect(
      api.calls.some((c) => c.method === "POST" && c.path === "/api/agents/runs/run-1/cancel"),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("has no Cancel and no notice for a completed run, and shows its result", async () => {
    const done = { ...RUN, state: "completed" as const, waitingOnPlanId: null, result: "Handled." };
    mount("/agents/runs/run-1", fakeApi({ runs: [done] }));
    await screen.findByRole("heading", { name: "Agent run", level: 1 });
    expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Handled.")).toBeTruthy();
    expect(screen.getByText(/Written by the agent/)).toBeTruthy();
  });

  it("refreshes while the run is not finished", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = fakeApi();
      mount("/agents/runs/run-1", api);
      await screen.findByRole("heading", { name: "Agent run", level: 1 });
      const before = api.calls.filter((c) => c.path === "/api/agents/runs/run-1").length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(api.calls.filter((c) => c.path === "/api/agents/runs/run-1").length).toBeGreaterThan(
        before,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Check this VM", () => {
  const vm = { vmid: 9001, name: "vm-example-01" };

  function mountCard(hasRuntime: boolean, api: ReturnType<typeof fakeApi>) {
    vi.stubGlobal("fetch", api.fetch);
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            { index: true, element: <CheckVmCard vm={vm} hasRuntime={hasRuntime} /> },
            { path: "agents/runs/:id", element: <p>Run page</p> },
            { path: "settings", element: <p>Settings page</p> },
          ],
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    return router;
  }

  it("starts a run about the VM, marked 'starts a run', and opens its page", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    const router = mountCard(true, api);
    const button = await screen.findByRole("button", { name: "Check this VM" });
    expect(
      document.querySelector("[data-slot=effect-mark][data-effect=run]")?.textContent,
    ).toContain("starts a run");
    await user.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents/runs/run-new"));
    const post = api.calls.find((c) => c.method === "POST" && c.path === "/api/agents/runs");
    expect(post?.body).toMatchObject({ contextIds: ["vm:9001"] });
    const sent = post?.body as { task: string; idempotencyKey: string };
    expect(sent.task).toBe(checkVmTask(vm));
    expect(typeof sent.idempotencyKey).toBe("string");
  });

  it("is disabled with its reason and a link to Settings when no runtime is configured", async () => {
    const api = fakeApi();
    mountCard(false, api);
    const button = (await screen.findByRole("button", {
      name: "Check this VM",
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toBe("check-vm-reason");
    expect(document.getElementById("check-vm-reason")?.textContent).toMatch(/No agent runtime/);
    expect(screen.getByRole("link", { name: "Add one in Settings" }).getAttribute("href")).toBe(
      "/settings",
    );
  });
});

describe("Settings > Agent runtimes", () => {
  function mountSettings(api: ReturnType<typeof fakeApi>) {
    vi.stubGlobal("fetch", api.fetch);
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          element: <AgentRuntimesSettings />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
  }

  it("lists runtimes with their key variable name and revokes one", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mountSettings(api);
    const list = await screen.findByRole("list", { name: "Agent runtimes" });
    expect(within(list).getByText("demo-agent")).toBeTruthy();
    expect(within(list).queryByText("ipk_abc")).toBeNull();
    expect(within(list).queryByRole("button", { name: /Revoke/ })).toBeNull();
    await user.click(within(list).getByRole("button", { name: "Edit demo-agent" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("ipk_abc")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Revoke demo-agent" }));
    await waitFor(() => expect(within(list).getByText("Revoked")).toBeTruthy());
  });

  it("adds a runtime by the NAME of its key variable and shows the agent key once", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mountSettings(api);
    await screen.findByRole("list", { name: "Agent runtimes" });
    await user.type(screen.getByLabelText("Name"), "hermes-example");
    await user.selectOptions(screen.getByLabelText("Kind"), "hermes");
    await user.type(screen.getByLabelText("Base URL"), "https://hermes.example.internal");
    await user.type(screen.getByLabelText("API key variable name"), "HERMES_API_KEY");
    await user.click(screen.getByRole("button", { name: "Add runtime" }));

    const created = await screen.findByRole("status");
    expect(created.textContent).toContain("ipk_secret_value");
    expect(created.textContent).toContain("https://infra.example.internal/mcp");
    const post = api.calls.find((c) => c.method === "POST" && c.path === "/api/agents/runtimes");
    expect(post?.body).toEqual({
      name: "hermes-example",
      kind: "hermes",
      role: "general",
      baseUrl: "https://hermes.example.internal",
      apiKeyEnv: "HERMES_API_KEY",
    });
    // The key is not in the table, and Dismiss removes it for good.
    expect(
      within(screen.getByRole("list", { name: "Agent runtimes" })).queryByText("ipk_secret_value"),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("ipk_secret_value")).toBeNull();
  });

  it("hides the base URL for the fake kind", async () => {
    const user = userEvent.setup();
    mountSettings(fakeApi());
    await screen.findByRole("list", { name: "Agent runtimes" });
    // The first kind offered is the fake, which runs inside the server and has no URL.
    expect(screen.queryByLabelText("Base URL")).toBeNull();
    await user.selectOptions(screen.getByLabelText("Kind"), "hermes");
    expect(screen.getByLabelText("Base URL")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Kind"), "fake");
    expect(screen.queryByLabelText("Base URL")).toBeNull();
  });
});

describe("Settings > Agent runtimes: capabilities and Check (spec 079 D4)", () => {
  const PAPERCLIP: RuntimeRow = {
    ...RUNTIME,
    id: "rt-pc",
    name: "paperclip",
    kind: "paperclip",
    baseUrl: "https://paperclip.example.internal",
    apiKeyEnv: "IP_PAPERCLIP_API_KEY",
    capabilities: { stream: false, cancel: true, resume: true },
  };
  const OPENCLAW: RuntimeRow = {
    ...RUNTIME,
    id: "rt-oc",
    name: "openclaw",
    kind: "openclaw",
    baseUrl: "https://openclaw.example.internal",
    apiKeyEnv: "IP_OPENCLAW_TOKEN",
    capabilities: { stream: true, cancel: true, resume: false },
  };

  function mountSettings(api: ReturnType<typeof fakeApi>) {
    vi.stubGlobal("fetch", api.fetch);
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          element: <AgentRuntimesSettings />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
  }

  it("shows each runtime's capabilities as words", async () => {
    mountSettings(fakeApi({ runtimes: [PAPERCLIP, OPENCLAW] }));
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Agent runtimes" });
    expect(list.querySelector("[data-slot=runtime-capabilities]")).toBeNull();
    const caps: (string | null)[] = [];
    for (const name of ["paperclip", "openclaw"]) {
      await user.click(within(list).getByRole("button", { name: `Edit ${name}` }));
      const dialog = await screen.findByRole("dialog");
      caps.push(dialog.querySelector("[data-slot=runtime-capabilities]")?.textContent ?? null);
      await user.click(within(dialog).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(caps).toEqual(["polls events, cancel, resume", "streams events, cancel"]);
  });

  it("Check shows the runtime answered", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ runtimes: [PAPERCLIP] });
    mountSettings(api);
    await user.click(await screen.findByRole("button", { name: "Check paperclip" }));
    const out = await screen.findByLabelText("Check result for paperclip");
    expect(out.textContent).toBe("Reachable");
    expect(api.calls.find((c) => c.path === "/api/agents/runtimes/rt-pc/check")?.method).toBe(
      "POST",
    );
  });

  it("an unreachable runtime shows Unreachable and nothing of its key", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      runtimes: [OPENCLAW],
      check: { ok: false, status: "Unreachable", detail: "the agent runtime could not be reached" },
    });
    mountSettings(api);
    await user.click(await screen.findByRole("button", { name: "Check openclaw" }));
    const out = await screen.findByLabelText("Check result for openclaw");
    expect(out.textContent).toBe("Unreachable: the agent runtime could not be reached");
    expect(document.body.textContent).not.toContain("oc-secret");
  });
});

describe("run page: runtime and the Paperclip issue (spec 079 D6)", () => {
  const PAPERCLIP_RUN: RunView = {
    ...RUN,
    runtimeId: "rt-pc",
    runtimeName: "paperclip",
    externalRef: "issue-7",
    state: "completed",
    waitingOnPlanId: null,
  };
  const PAPERCLIP_RT: RuntimeRow = {
    ...RUNTIME,
    id: "rt-pc",
    name: "paperclip",
    kind: "paperclip",
    baseUrl: "https://paperclip.example.internal/",
  };

  it("shows the runtime name and kind, and the issue URL as text only", async () => {
    mount("/agents/runs/run-1", fakeApi({ runs: [PAPERCLIP_RUN], runtimes: [PAPERCLIP_RT] }));
    const issue = await screen.findByText("https://paperclip.example.internal/issues/issue-7");
    expect(issue.closest("a")).toBeNull();
    expect(document.querySelector("[data-slot=run-runtime]")?.textContent).toBe(
      "Runtime: paperclip (paperclip)",
    );
  });

  it("shows no issue URL for another kind of runtime", async () => {
    mount("/agents/runs/run-1", fakeApi());
    await screen.findByText(/Runtime: demo-agent/);
    await waitFor(() =>
      expect(document.querySelector("[data-slot=run-runtime]")?.textContent).toBe(
        "Runtime: demo-agent (fake)",
      ),
    );
    expect(document.querySelector("[data-slot=run-issue-url]")).toBeNull();
  });
});

describe("run.waiting evidence body", () => {
  it("shows the run's pill and links the run and the plan it waits on", async () => {
    vi.stubGlobal("fetch", fakeApi().fetch);
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <RunWaitingEvidence
              item={
                {
                  kind: "run.waiting",
                  entity: { kind: "run", id: "run-1", name: "x", href: "/agents/runs/run-1" },
                } as never
              }
            />
          ),
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    const section = await screen.findByRole("region", { name: "The run" });
    expect(section.querySelector("[data-slot=status-badge]")?.textContent).toBe("input required");
    expect(within(section).getByRole("link", { name: "Open the run" }).getAttribute("href")).toBe(
      "/agents/runs/run-1",
    );
    expect(within(section).getByRole("link", { name: "Open the plan" }).getAttribute("href")).toBe(
      "/plans/plan-example-1",
    );
  });
});
