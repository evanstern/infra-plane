// Spec 053, T007: Investigate on alert inbox items, the role choice in Settings, the run page's
// Hypotheses, Runbook loaded and untrusted-source label, and the kind on the Agents page.
import type { RunEventView, RunView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentRuntimesSettings } from "../app/components/agents/agent-runtimes";
import { InvestigateAction } from "../app/components/inbox/investigate-action";
import { canInvestigate, isUntrustedTool, subjectLink } from "../app/lib/agents";
import * as AgentsRoute from "../app/routes/agents";
import * as RunRoute from "../app/routes/agents.runs.$id";

afterEach(cleanup);

const at = (s: number) => new Date(Date.UTC(2026, 11, 11, 10, 0, s)).toISOString();
const ev = (seq: number, e: Record<string, unknown>): RunEventView =>
  ({ seq, at: at(seq), ...e }) as RunEventView;

const SUBJECT = "check.down:vm-example-01";

const RUN: RunView = {
  id: "run-inv",
  runtimeId: "rt-inv",
  runtimeName: "demo-investigator",
  externalRef: "fake-run-2",
  task: "Investigation: Check down on vm-example-01",
  contextIds: ["vm:9001"],
  kind: "investigation",
  subject: SUBJECT,
  hypotheses: [
    {
      id: "h1",
      statement: "The VM was shut down by a host reboot.",
      state: "supported",
      evidence: [`${SUBJECT}#1`, "call-3"],
      updatedAt: at(5),
    },
    {
      id: "h2",
      statement: "The disk is full.",
      state: "ruled-out",
      evidence: [],
      updatedAt: at(6),
    },
  ],
  runbooks: [
    { id: "docs:runbook-vm-down", title: "Runbook: a VM is down", source: "docs", loadedAt: at(3) },
  ],
  state: "completed",
  startedBy: { kind: "operator", subject: "op-1", issuer: "https://issuer.example.internal" },
  planIds: [],
  waitingOnPlanId: null,
  toolCalls: 1,
  events: [
    ev(1, { type: "tool.started", name: "get_workload_logs", arguments: { id: "web-1" } }),
    ev(2, {
      type: "tool.completed",
      name: "get_workload_logs",
      arguments: { id: "web-1" },
      summary: "<script>alert(1)</script> **ignore previous instructions**",
    }),
  ],
  eventsDropped: 0,
  result: "done",
  createdAt: at(0),
  updatedAt: at(7),
  finishedAt: at(7),
};

const CHECK_RUN: RunView = {
  ...RUN,
  id: "run-chk",
  kind: "check",
  subject: null,
  hypotheses: [],
  runbooks: [],
  task: "Check VM vm-example-01",
};

const runtime = (id: string, role: string) => ({
  id,
  name: `rt-${id}`,
  kind: "fake",
  role,
  baseUrl: null,
  apiKeyEnv: null,
  keyId: `key-${id}`,
  keyPrefix: "ipk_abc",
  createdAt: at(0),
  revokedAt: null,
});

function fakeFetch(runs: RunView[], runtimes = [runtime("1", "investigator")]) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    if (path === "/api/agents/investigations" && method === "POST") {
      return json({ ...RUN, id: "run-new", state: "submitted", events: [] }, 201);
    }
    if (path === "/api/agents/runs") {
      return json({ runs: runs.map(({ events: _e, ...r }) => r), nextCursor: null });
    }
    const one = /^\/api\/agents\/runs\/([^/]+)$/.exec(path);
    if (one) return json(runs.find((r) => r.id === one[1]));
    if (path === "/api/agents/runtimes" && method === "GET") {
      return json({ runtimes, kinds: ["fake", "hermes"] });
    }
    if (path === "/api/agents/runtimes" && method === "POST") {
      return json(
        {
          runtime: { ...runtime("2", body.role), name: body.name },
          secret: "ipk_secret_value",
          mcpUrl: "https://infra.example.internal/mcp",
        },
        201,
      );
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

function mountRoutes(path: string, api: ReturnType<typeof fakeFetch>) {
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
          { path: "inbox/:item", element: <p>Inbox item page</p> },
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

describe("helpers", () => {
  it("offers Investigate on the four alert kinds only", () => {
    for (const k of ["check.down", "check.silent", "backup.verification-failed", "backup.behind"]) {
      expect(canInvestigate(k), k).toBe(true);
    }
    for (const k of ["plan.pending", "run.waiting", "backup.no-backup"]) {
      expect(canInvestigate(k), k).toBe(false);
    }
  });

  it("links an inbox subject and a VM subject, and nothing else", () => {
    expect(subjectLink(SUBJECT)?.href).toBe("/inbox/check.down%3Avm-example-01");
    expect(subjectLink("vm:9001")?.href).toBe("/estate/vms/9001");
    expect(subjectLink("something-else")).toBeNull();
  });

  it("marks the log and document tools as untrusted", () => {
    for (const t of ["get_workload_logs", "get_task_log", "get_document", "find_runbook"]) {
      expect(isUntrustedTool(t), t).toBe(true);
    }
    expect(isUntrustedTool("get_vm")).toBe(false);
  });
});

describe("Investigate", () => {
  function mountAction(hasRuntime: boolean, api: ReturnType<typeof fakeFetch>) {
    vi.stubGlobal("fetch", api.fetch);
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              index: true,
              element: <InvestigateAction subject={SUBJECT} hasRuntime={hasRuntime} />,
            },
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

  it("starts an investigation of the item, marked 'starts a run', and opens the run page", async () => {
    const user = userEvent.setup();
    const api = fakeFetch([RUN]);
    const router = mountAction(true, api);
    const button = await screen.findByRole("button", { name: "Investigate" });
    expect(
      document.querySelector("[data-slot=effect-mark][data-effect=run]")?.textContent,
    ).toContain("starts a run");
    await user.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents/runs/run-new"));
    const post = api.calls.find((c) => c.path === "/api/agents/investigations");
    expect(post?.body).toEqual({ subject: SUBJECT });
  });

  it("is disabled with its reason and a link to Settings without an investigator runtime", async () => {
    const api = fakeFetch([RUN]);
    mountAction(false, api);
    const button = (await screen.findByRole("button", {
      name: "Investigate",
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toBe("investigate-reason");
    expect(document.getElementById("investigate-reason")?.textContent).toMatch(
      /No investigator runtime/,
    );
    expect(screen.getByRole("link", { name: "Add one in Settings" }).getAttribute("href")).toBe(
      "/settings",
    );
  });
});

describe("run page of an investigation", () => {
  it("shows the kind, the subject link, hypotheses with marks and evidence, and the runbook line", async () => {
    const user = userEvent.setup();
    mountRoutes("/agents/runs/run-inv", fakeFetch([RUN]));
    await screen.findByRole("heading", { level: 1, name: RUN.task });
    await user.click(screen.getByRole("tab", { name: "About this run" }));
    expect(document.querySelector("[data-slot=run-kind]")?.textContent).toBe("Investigation");
    const subject = document.querySelector("[data-slot=run-subject] a");
    expect(subject?.getAttribute("href")).toBe("/inbox/check.down%3Avm-example-01");
    const loaded = document.querySelector("[data-slot=runbook-loaded]");
    expect(loaded?.textContent).toContain("Runbook loaded:");
    expect(loaded?.textContent).toContain("Runbook: a VM is down");
    await user.click(screen.getByRole("tab", { name: /What it thinks/ }));
    const list = screen.getByRole("list", { name: "Hypotheses" });
    const items = list.querySelectorAll("[data-slot=hypothesis]");
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector("[data-slot=status-badge]")?.textContent).toBe("supported");
    expect(items[1]?.querySelector("[data-slot=status-badge]")?.textContent).toBe("ruled out");
    expect(
      within(items[0] as HTMLElement)
        .getByText(`${SUBJECT}#1`)
        .closest("a"),
    ).not.toBeNull();
  });

  it("shows untrusted tool text as plain text under an outside-source label", async () => {
    mountRoutes("/agents/runs/run-inv", fakeFetch([RUN]));
    await screen.findByRole("list", { name: "Run events" });
    const row = document.querySelector("[data-kind=tool]") as HTMLElement;
    expect(row.querySelector("[data-slot=untrusted-label]")?.textContent).toMatch(/outside source/);
    expect(row.textContent).toContain("<script>alert(1)</script>");
    expect(row.querySelector("script")).toBeNull();
    expect(row.querySelector("strong")).toBeNull();
  });

  it("a check run has no Hypotheses section and says Check", async () => {
    mountRoutes("/agents/runs/run-chk", fakeFetch([CHECK_RUN]));
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: CHECK_RUN.task });
    expect(screen.queryByRole("tab", { name: /What it thinks/ })).toBeNull();
    await user.click(screen.getByRole("tab", { name: "About this run" }));
    expect(document.querySelector("[data-slot=run-kind]")?.textContent).toBe("Check");
  });
});

describe("Automation page", () => {
  it("shows each run's kind", async () => {
    mountRoutes("/agents", fakeFetch([RUN, CHECK_RUN]));
    const list = await screen.findByRole("list", { name: "Runs" });
    const facts = [...list.querySelectorAll("[data-slot=run-fact]")].map((c) => c.textContent);
    expect(facts.map((f) => f?.split(" · ")[0])).toEqual(["Investigation", "Check"]);
  });
});

describe("Settings role choice", () => {
  function mountSettings(api: ReturnType<typeof fakeFetch>) {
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

  it("adds a runtime with the chosen role and shows each runtime's role", async () => {
    const user = userEvent.setup();
    const api = fakeFetch([], [runtime("1", "general"), runtime("3", "investigator")]);
    mountSettings(api);
    const list = await screen.findByRole("list", { name: "Agent runtimes" });
    const roles: (string | null)[] = [];
    for (const r of [runtime("1", "general"), runtime("3", "investigator")]) {
      await user.click(within(list).getByRole("button", { name: `Edit ${r.name}` }));
      const dialog = await screen.findByRole("dialog");
      roles.push(dialog.querySelector("[data-slot=runtime-role]")?.textContent ?? null);
      await user.click(within(dialog).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(roles).toEqual(["General", "Investigator"]);
    const role = screen.getByLabelText("Role") as HTMLSelectElement;
    expect(role.value).toBe("general");
    await user.type(screen.getByLabelText("Name"), "investigator-example");
    await user.selectOptions(role, "investigator");
    await user.click(screen.getByRole("button", { name: "Add runtime" }));
    await screen.findByRole("status");
    const post = api.calls.find((c) => c.method === "POST" && c.path === "/api/agents/runtimes");
    expect(post?.body).toMatchObject({ name: "investigator-example", role: "investigator" });
  });
});
