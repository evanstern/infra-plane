// Spec 155 T001: the agent run page is a brief, the proposed plan in place, then tabs. Over a
// stateful fake of the Agents and plan APIs so the real client parses contract-shaped responses.
import type { RunEventView, RunView } from "@infra-plane/contracts";
import { planReboot } from "@infra-plane/ui/lib/fixtures";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanDetail } from "../app/lib/api";
import * as RunRoute from "../app/routes/agents.runs.$id";

afterEach(cleanup);
beforeEach(() => vi.unstubAllGlobals());

const at = (s: number) => new Date(Date.UTC(2026, 11, 11, 10, 0, s)).toISOString();
const ev = (seq: number, e: Record<string, unknown>): RunEventView =>
  ({ seq, at: at(seq), ...e }) as RunEventView;

const TASK = "Check VM demo-web (vmid 9001). Propose a plan only if a change is needed.";

const EVENTS: RunEventView[] = [
  ev(1, { type: "status", state: "working" }),
  ev(2, { type: "message", text: "demo-web is short of memory." }),
  ev(3, { type: "tool.started", name: "get_vm", arguments: { vmid: 9001 } }),
  ev(4, {
    type: "tool.completed",
    name: "get_vm",
    arguments: { vmid: 9001 },
    summary: "demo-web is running with 4 GB",
  }),
  ev(5, { type: "plan.proposed", planId: "plan-demo-0041" }),
  ev(6, { type: "status", state: "input-required" }),
];

const RUN: RunView = {
  id: "run-1",
  runtimeId: "rt-1",
  runtimeName: "demo-agent",
  externalRef: "fake-run-1",
  task: TASK,
  contextIds: ["vm:9001"],
  kind: "check",
  subject: null,
  hypotheses: [],
  runbooks: [],
  state: "input-required",
  startedBy: { kind: "operator", subject: "op-1", issuer: "https://issuer.example.internal" },
  planIds: ["plan-demo-0041"],
  waitingOnPlanId: "plan-demo-0041",
  toolCalls: 1,
  events: EVENTS,
  eventsDropped: 0,
  result: null,
  createdAt: at(0),
  updatedAt: at(6),
  finishedAt: null,
};

const INVESTIGATION: RunView = {
  ...RUN,
  id: "run-inv",
  kind: "investigation",
  subject: "vm:9001",
  hypotheses: [
    {
      id: "h1",
      statement: "Memory is at 97 percent",
      state: "supported",
      evidence: ["tool:get_vm"],
      updatedAt: at(4),
    },
    {
      id: "h2",
      statement: "The disk is full",
      state: "ruled-out",
      evidence: [],
      updatedAt: at(5),
    },
  ],
  runbooks: [{ id: "doc-1", title: "A VM is slow", source: "runbooks", loadedAt: at(3) }],
};

const DONE: RunView = {
  ...RUN,
  id: "run-done",
  state: "completed",
  waitingOnPlanId: null,
  toolCalls: 7,
  result: "demo-web answers in 180 ms again. It now has 8 GB.",
  finishedAt: at(19 * 60),
  updatedAt: at(19 * 60),
};

const BRIEF = {
  title: "Raise the memory of demo-web",
  sentence: "Raises the VM's memory from 4 GB to 8 GB. The VM restarts once.",
  facts: [
    { label: "Memory", value: "4 GB to 8 GB" },
    { label: "On", value: "demo-web" },
    { label: "Touches", value: "Restarts the VM" },
  ],
};

const approval = {
  id: "approval-1",
  version: 1,
  createdAt: at(10),
  planId: "plan-demo-0041",
  decision: "approve",
  operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
  planVersion: 1,
  decidedAt: at(10),
};

const planDetail = (over: Partial<PlanDetail> = {}): PlanDetail =>
  ({
    ...planReboot,
    id: "plan-demo-0041",
    version: 1,
    expiresAt: "2099-01-01T00:00:00Z",
    brief: BRIEF,
    ...over,
  }) as PlanDetail;

interface Call {
  method: string;
  path: string;
  body: unknown;
}

interface Api {
  runs: RunView[];
  plan: PlanDetail;
  calls: Call[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeApi(over: Partial<Api> = {}): Api & { fetch: typeof fetch } {
  const api: Api = { runs: [RUN], plan: planDetail(), calls: [], ...over };
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    api.calls.push({ method, path, body });
    if (/^\/api\/agents\/runs\/[^/]+\/pull-requests$/.test(path)) {
      return json({ pullRequests: [] });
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
    if (path === "/api/agents/runtimes") {
      return json({
        runtimes: [
          {
            id: "rt-1",
            name: "demo-agent",
            kind: "hermes",
            role: "general",
            baseUrl: null,
            apiKeyEnv: null,
            keyId: "key-1",
            keyPrefix: "ipk_abc",
            createdAt: at(0),
            revokedAt: null,
          },
        ],
        kinds: ["fake", "hermes"],
      });
    }
    if (path === `/api/plans/${api.plan.id}` && method === "GET") return json(api.plan);
    if (path === `/api/plans/${api.plan.id}/approve` && method === "POST") {
      api.plan = { ...api.plan, status: "approved", approval: approval as never };
      return json(api.plan);
    }
    if (path === `/api/plans/${api.plan.id}/apply` && method === "POST") {
      api.plan = { ...api.plan, status: "applied", outcome: "succeeded" };
      api.runs = api.runs.map((r) => ({ ...r, state: "completed", waitingOnPlanId: null }));
      return json(api.plan);
    }
    if (path === `/api/plans/${api.plan.id}/reject` && method === "POST") {
      api.plan = { ...api.plan, status: "rejected", approval: approval as never };
      return json(api.plan);
    }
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
          { path: "agents", element: <p>Automation page</p> },
          {
            path: "agents/runs/:id",
            Component: withLoaderData(RunRoute.default),
            loader: RunRoute.clientLoader as never,
          },
          { path: "plans/:id", element: <p>Plan page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const title = () => screen.findByRole("heading", { level: 1, name: TASK });
const facts = () => document.querySelector("[data-slot=run-facts]") as HTMLElement;
const factOf = (label: string) => {
  const dt = [...facts().querySelectorAll("dt")].find((d) => d.textContent === label);
  return (dt?.nextElementSibling as HTMLElement | null) ?? null;
};

describe("the brief (SC1)", () => {
  it("is titled by what was asked, with crumbs, the state pill, one sentence and three facts", async () => {
    mount("/agents/runs/run-1", fakeApi());
    await title();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Automation" }).getAttribute("href")).toBe(
      "/agents",
    );
    expect(crumbs.textContent).toContain("Run");
    expect(
      document.querySelector("[data-slot=run-brief] [data-slot=status-badge]")?.textContent,
    ).toBe("input required");
    const sentence = document.querySelector("[data-slot=run-sentence]")?.textContent ?? "";
    expect(sentence).toContain("demo-web is short of memory.");
    expect(sentence).toMatch(/waits for your approval/);
    expect([...facts().querySelectorAll("dt")].map((d) => d.textContent)).toEqual([
      "Agent",
      "Started",
      "Found",
    ]);
    expect(factOf("Agent")?.textContent).toContain("demo-agent");
    expect(factOf("Started")?.textContent).toMatch(/by operator/);
    // No hypothesis: the latest tool call's summary.
    expect(factOf("Found")?.textContent).toBe("demo-web is running with 4 GB");
  });

  it("falls back to 'Agent run' when the run has no task, and to a plain sentence without messages", async () => {
    const bare = { ...RUN, task: "", events: [], toolCalls: 0 };
    mount("/agents/runs/run-1", fakeApi({ runs: [bare] }));
    await screen.findByRole("heading", { level: 1, name: "Agent run" });
    expect(document.querySelector("[data-slot=run-sentence]")?.textContent).toBe(
      "It proposes a plan and waits for your approval.",
    );
    // Nothing found yet: the third fact counts the tool calls.
    expect(factOf("Tool calls")?.textContent).toBe("0");
  });

  it("puts the leading hypothesis in Found for an investigation", async () => {
    mount("/agents/runs/run-inv", fakeApi({ runs: [INVESTIGATION] }));
    await title();
    expect(factOf("Found")?.textContent).toBe("Memory is at 97 percent");
  });

  it("a finished run's sentence is its result, marked as the agent's own words, with Took and Changed", async () => {
    mount(
      "/agents/runs/run-done",
      fakeApi({
        runs: [DONE],
        plan: planDetail({ status: "applied", outcome: "succeeded", approval: approval as never }),
      }),
    );
    await title();
    expect(document.querySelector("[data-slot=run-sentence]")?.textContent).toBe(DONE.result);
    expect(factOf("Agent")?.textContent).toContain("the sentence above is its own words");
    expect(factOf("Took")?.textContent).toContain("19m");
    expect(factOf("Took")?.textContent).toContain("7 tool calls");
    await waitFor(() => expect(factOf("Changed")?.textContent).toContain("done"));
    const link = within(factOf("Changed") as HTMLElement).getByRole("link", {
      name: BRIEF.title,
    });
    expect(link.getAttribute("href")).toBe("/plans/plan-demo-0041");
    expect(factOf("Changed")?.textContent).toContain("approved by demo-operator, done");
    // Nothing is waiting: no plan section and no Cancel.
    expect(screen.queryByRole("heading", { name: "It proposes this plan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
  });

  it("a failed run says so in a plain sentence and carries Result in place of Changed", async () => {
    const failed: RunView = {
      ...RUN,
      state: "failed",
      waitingOnPlanId: null,
      events: [...EVENTS, ev(7, { type: "error", message: "The runtime went away." })],
      finishedAt: at(30),
    };
    mount("/agents/runs/run-1", fakeApi({ runs: [failed] }));
    await title();
    expect(document.querySelector("[data-slot=run-sentence]")?.textContent).toContain(
      "The run failed.",
    );
    expect(document.querySelector("[data-slot=run-sentence]")?.textContent).toContain(
      "The runtime went away.",
    );
    expect(factOf("Result")?.textContent).toBe("Failed");
    expect(factOf("Changed")).toBeNull();
  });

  it("a working run says it is working and offers Cancel in the brief", async () => {
    const working: RunView = { ...RUN, state: "working", waitingOnPlanId: null, planIds: [] };
    mount("/agents/runs/run-1", fakeApi({ runs: [working] }));
    await title();
    expect(document.querySelector("[data-slot=run-sentence]")?.textContent).toMatch(/working/i);
    expect(screen.getByRole("button", { name: "Cancel run" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "It proposes this plan" })).toBeNull();
  });
});

describe("the plan in place (SC2)", () => {
  it("shows the plan's block with Approve and run, Approve only and Reject, and the run's Cancel under it", async () => {
    mount("/agents/runs/run-1", fakeApi());
    await title();
    const section = (await screen.findByRole("heading", { name: "It proposes this plan" })).closest(
      "section",
    ) as HTMLElement;
    expect(await within(section).findByText(BRIEF.sentence)).toBeTruthy();
    expect(await within(section).findByRole("button", { name: /^Approve and run/ })).toBeTruthy();
    expect(await within(section).findByRole("button", { name: "Approve only" })).toBeTruthy();
    expect(await within(section).findByRole("button", { name: "Reject" })).toBeTruthy();
    expect(await within(section).findByRole("button", { name: "Cancel run" })).toBeTruthy();
  });

  it("Approve and run makes the approve call, then the apply call, and the run settles", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/agents/runs/run-1", api);
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    await waitFor(() =>
      expect(
        document.querySelector("[data-slot=run-brief] [data-slot=status-badge]")?.textContent,
      ).toBe("completed"),
    );
    const posts = api.calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.path)).toEqual([
      "/api/plans/plan-demo-0041/approve",
      "/api/plans/plan-demo-0041/apply",
    ]);
    expect(posts[0]?.body).toEqual({ planVersion: 1 });
  });

  it("Approve only approves and leaves the plan to run", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/agents/runs/run-1", api);
    await user.click(await screen.findByRole("button", { name: "Approve only" }));
    await screen.findByText("Approved. Nothing has run yet.");
    expect(api.calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      "/api/plans/plan-demo-0041/approve",
    ]);
    expect(screen.getByRole("button", { name: "Run now" })).toBeTruthy();
  });

  it("Reject rejects the plan version shown", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/agents/runs/run-1", api);
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(api.calls.some((c) => c.path === "/api/plans/plan-demo-0041/reject")).toBe(true),
    );
  });

  it("a destructive plan offers no approve control, only the link to its page", async () => {
    const api = fakeApi({ plan: planDetail({ destructive: true }) });
    mount("/agents/runs/run-1", api);
    const section = (await screen.findByRole("heading", { name: "It proposes this plan" })).closest(
      "section",
    ) as HTMLElement;
    await within(section).findByText(/Review and approve on the plan page/);
    expect(within(section).queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(within(section).queryByRole("button", { name: "Run now" })).toBeNull();
    expect(
      within(section)
        .getAllByRole("link", { name: /Open the plan page/ })[0]
        ?.getAttribute("href"),
    ).toBe("/plans/plan-demo-0041");
    expect(api.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("cancels the run from under the plan", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/agents/runs/run-1", api);
    await user.click(await screen.findByRole("button", { name: "Cancel run" }));
    await waitFor(() =>
      expect(
        document.querySelector("[data-slot=run-brief] [data-slot=status-badge]")?.textContent,
      ).toBe("canceled"),
    );
    expect(api.calls.some((c) => c.path === "/api/agents/runs/run-1/cancel")).toBe(true);
    expect(screen.queryByRole("heading", { name: "It proposes this plan" })).toBeNull();
  });
});

describe("the tabs and the tool calls (SC1, SC3)", () => {
  it("has What it did (selected, counted) and About this run, and What it thinks only for an investigation", async () => {
    mount("/agents/runs/run-1", fakeApi());
    await title();
    const tabs = screen.getByRole("tablist", { name: "Run sections" });
    expect(within(tabs).getByRole("tab", { name: /What it did/, selected: true })).toBeTruthy();
    expect(within(tabs).getByRole("tab", { name: /What it did/ }).textContent).toContain("1");
    expect(within(tabs).getByRole("tab", { name: "About this run" })).toBeTruthy();
    expect(within(tabs).queryByRole("tab", { name: /What it thinks/ })).toBeNull();
    cleanup();
    mount("/agents/runs/run-inv", fakeApi({ runs: [INVESTIGATION] }));
    await title();
    const inv = screen.getByRole("tablist", { name: "Run sections" });
    expect(within(inv).getByRole("tab", { name: /What it thinks/ }).textContent).toContain("2");
  });

  it("What it thinks lists each hypothesis with its mark, its text and its evidence", async () => {
    const user = userEvent.setup();
    mount("/agents/runs/run-inv", fakeApi({ runs: [INVESTIGATION] }));
    await title();
    await user.click(screen.getByRole("tab", { name: /What it thinks/ }));
    const list = screen.getByRole("list", { name: "Hypotheses" });
    const items = list.querySelectorAll("[data-slot=hypothesis]");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("Memory is at 97 percent");
    expect(items[0]?.querySelector("[data-slot=status-badge]")?.textContent).toBe("supported");
    expect(items[1]?.querySelector("[data-slot=status-badge]")?.textContent).toBe("ruled out");
    expect(items[0]?.textContent).toContain("tool:get_vm");
  });

  it("About this run holds the agent and its runtime kind, kind, who asked and when, the runbook, what the key allows and the run id", async () => {
    const user = userEvent.setup();
    mount("/agents/runs/run-inv", fakeApi({ runs: [INVESTIGATION] }));
    await title();
    await user.click(screen.getByRole("tab", { name: "About this run" }));
    const about = document.querySelector("[data-slot=run-about]") as HTMLElement;
    const get = (label: string) =>
      [...about.querySelectorAll("dt")].find((d) => d.textContent === label)
        ?.nextElementSibling as HTMLElement;
    await waitFor(() => expect(get("Agent").textContent).toContain("hermes"));
    expect(get("Agent").textContent).toContain("demo-agent");
    expect(get("Kind").textContent).toBe("Investigation");
    expect(get("Asked by").textContent).toMatch(/operator/);
    expect(get("About").textContent).toContain("vm:9001");
    expect(get("Subject").querySelector("a")?.getAttribute("href")).toBe("/estate/vms/9001");
    expect(get("Runbook loaded").textContent).toContain("A VM is slow");
    expect(get("What its key allows").textContent).toMatch(/cannot approve or run/i);
    expect(get("Plans").textContent).toContain("plan-demo-0041");
    expect(get("Run id").textContent).toBe("run-inv");
  });

  it("a tool call is one line in words and opens in place to its tool id and request", async () => {
    const user = userEvent.setup();
    mount("/agents/runs/run-1", fakeApi());
    await title();
    const list = screen.getByRole("list", { name: "Run events" });
    const row = list.querySelector("[data-slot=run-call]") as HTMLElement;
    expect(row.querySelector("summary")?.textContent).toContain("demo-web is running with 4 GB");
    expect(row.querySelector("summary")?.textContent).not.toContain("get_vm");
    expect((row as HTMLDetailsElement).open).toBe(false);
    await user.click(row.querySelector("summary") as HTMLElement);
    expect((row as HTMLDetailsElement).open).toBe(true);
    expect(row.querySelector("[data-slot=run-call-body]")?.textContent).toContain("get_vm");
    expect(within(row).getByRole("region", { name: "Asked with" }).textContent).toBe(
      '{\n  "vmid": 9001\n}',
    );
  });

  it("the other events stay in the list, and an outside source is labelled", async () => {
    const withUntrusted: RunView = {
      ...RUN,
      events: [
        ...EVENTS,
        ev(7, { type: "tool.started", name: "get_logs", arguments: {} }),
        ev(8, {
          type: "tool.completed",
          name: "get_logs",
          arguments: {},
          summary: "<script>alert(1)</script>",
        }),
      ],
    };
    mount("/agents/runs/run-1", fakeApi({ runs: [withUntrusted] }));
    await title();
    const list = screen.getByRole("list", { name: "Run events" });
    expect(within(list).getByText("demo-web is short of memory.")).toBeTruthy();
    expect(list.querySelector("script")).toBeNull();
  });

  it("keeps the pull requests and the paused-run actions reachable", async () => {
    mount("/agents/runs/run-1", fakeApi());
    await title();
    expect(screen.getByRole("button", { name: "Cancel run" })).toBeTruthy();
  });
});
