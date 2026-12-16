// Spec 118 SC7: the Agents page lists runbooks; the runbook page shows steps, the run's state and
// its history; a changed document is flagged; the entity Docs tab offers Run with `entity`
// filled. Over a stateful fake of the runbook API so the real client parses contract-shaped bodies.
import type {
  RunbookListView,
  RunbookRunView,
  RunbookStepView,
  RunbookView,
} from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EntityRunbooks } from "../app/components/runbooks/entity-runbooks";
import { pillStateOf, proseBlocks, runbookPath } from "../app/lib/runbooks";
import * as AgentsRoute from "../app/routes/agents";
import * as RunbookRoute from "../app/routes/agents.runbooks.$id";

afterEach(cleanup);

const ID = "docs:runbook-snapshot-vm";
const OPERATOR = { kind: "operator", subject: "op-1", issuer: "https://issuer.example.internal" };
const at = "2026-12-11T10:00:00.000Z";

const cell = (index: number, tool: string, effect: "read" | "change", valid = true) => ({
  index,
  title: `Step ${index + 1} title`,
  tool,
  input: valid ? { vmid: "{{vmid}}" } : null,
  valid,
  reason: valid ? null : 'unknown tool "nope"',
  effect: valid ? effect : null,
  line: 3 + index * 4,
  kind: "tool" as const,
  host: null,
  timeoutSec: null,
});

const RUNBOOK: RunbookView = {
  id: ID,
  title: "Runbook: snapshot a VM",
  source: "docs",
  locator: "runbooks/snapshot-vm.md",
  url: null,
  version: "v1",
  updatedAt: at,
  params: [
    { name: "entity", description: "The VM to snapshot", default: null },
    { name: "snapshot", description: "Snapshot name", default: "runbook-snapshot" },
  ],
  paramsError: null,
  segments: [
    { kind: "prose", text: "# Snapshot a VM\n\nRead first, then snapshot." },
    { kind: "cell", cell: cell(0, "get_vm", "read") },
    { kind: "cell", cell: cell(1, "plan_change", "change") },
    { kind: "cell", cell: cell(2, "nope", "read", false) },
  ],
  runnableSteps: 2,
  invalidSteps: 1,
  truncated: false,
  hostCommands: "on" as const,
};

const blank = (index: number, tool: string | null, over: Partial<RunbookStepView> = {}) =>
  ({
    index,
    title: `Step ${index + 1} title`,
    tool,
    effect: tool === "plan_change" ? "change" : "read",
    state: "pending",
    input: { vmid: 9004 },
    startedAt: null,
    finishedAt: null,
    summary: null,
    raw: null,
    rawTruncated: false,
    errorCode: null,
    errorMessage: null,
    auditEntryId: null,
    planId: null,
    planState: null,
    skipReason: null,
    invalid: false,
    ...over,
  }) as RunbookStepView;

const freshRun = (over: Partial<RunbookRunView> = {}): RunbookRunView => ({
  id: "urn:infra-plane:runbook-run:00000000-0000-4000-8000-000000000001",
  runbookId: ID,
  runbookTitle: RUNBOOK.title,
  source: "docs",
  version: "v1",
  params: { entity: "vm:9004" },
  startedBy: OPERATOR as RunbookRunView["startedBy"],
  startedAt: at,
  finishedAt: null,
  state: "open",
  steps: [
    blank(0, "get_vm"),
    blank(1, "plan_change"),
    blank(2, null, { state: "skipped", invalid: true, input: null, skipReason: "invalid step" }),
  ],
  documentChanged: false,
  currentVersion: "v1",
  nextStep: 0,
  ...over,
});

interface Api {
  run: RunbookRunView | null;
  runbook?: RunbookView;
  currentVersion: string;
  calls: { method: string; path: string; body: unknown }[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeApi(over: Partial<Api> = {}): Api & { fetch: typeof fetch } {
  const api: Api = { run: null, currentVersion: "v1", calls: [], ...over };
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    api.calls.push({ method, path, body });
    if (path === "/api/runbooks") {
      const list: RunbookListView = {
        runbooks: [
          {
            id: ID,
            title: RUNBOOK.title,
            source: "docs",
            locator: RUNBOOK.locator,
            runnableSteps: 2,
            invalidSteps: 1,
            lastRun: api.run
              ? { id: api.run.id, state: api.run.state, startedAt: api.run.startedAt }
              : null,
          },
          {
            id: "docs:runbook",
            title: "Backup runbook",
            source: "docs",
            locator: "runbooks/demo-web.md",
            runnableSteps: 0,
            invalidSteps: 0,
            lastRun: null,
          },
        ],
        skipped: [],
      };
      return json(list);
    }
    if (path.startsWith("/api/runbooks/get")) return json(api.runbook ?? RUNBOOK);
    if (path.startsWith("/api/runbooks/runs?")) {
      return json({
        runs: api.run
          ? [
              {
                ...api.run,
                currentVersion: api.currentVersion,
                documentChanged: api.currentVersion !== api.run.version,
              },
            ]
          : [],
      });
    }
    if (path === "/api/runbooks/runs" && method === "POST") {
      api.run = freshRun({ params: body.params });
      return json(api.run, 201);
    }
    const step = /^\/api\/runbooks\/runs\/[^/]+\/step$/.exec(path);
    if (step && api.run) {
      const r = api.run;
      if (body.step === 0 || body.toNextWrite) {
        api.run = {
          ...r,
          nextStep: 1,
          steps: r.steps.map((s) =>
            s.index === 0
              ? {
                  ...s,
                  state: "succeeded",
                  summary: "get_vm: 3 fields returned",
                  raw: '{"vmid": 9004}',
                }
              : s,
          ),
        };
        return json({ run: api.run, preview: null });
      }
      if (body.confirm) {
        api.run = {
          ...r,
          nextStep: null,
          steps: r.steps.map((s) =>
            s.index === 1
              ? {
                  ...s,
                  state: "waiting-plan",
                  planId: "urn:infra-plane:plan:00000000-0000-4000-8000-0000000000aa",
                  planState: "pending",
                  summary: "Proposed a plan (plan_change).",
                  raw: "{}",
                }
              : s,
          ),
        };
        return json({ run: api.run, preview: null });
      }
      return json({
        run: r,
        preview: {
          operation: "plan_change",
          summary: "Propose a plan for snapshot.create.",
          effect: "change",
          records: [],
          reasonRequired: false,
        },
      });
    }
    if (/^\/api\/runbooks\/runs\/[^/]+$/.test(path) && api.run) {
      return json({
        ...api.run,
        currentVersion: api.currentVersion,
        documentChanged: api.currentVersion !== api.run.version,
      });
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
          {
            path: "agents",
            Component: withLoaderData(AgentsRoute.default),
            loader: AgentsRoute.clientLoader,
          },
          {
            path: "agents/runbooks/:id",
            Component: withLoaderData(RunbookRoute.default),
            loader: RunbookRoute.clientLoader as never,
          },
          { path: "plans/:id", element: <p>Plan page</p> },
          { path: "docs-tab", element: <EntityRunbooks entity="vm:9004" /> },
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

describe("runbook helpers", () => {
  it("splits prose into headings, lists and paragraphs", () => {
    expect(proseBlocks("# Title\n\nOne\ntwo\n\n- a\n- b\n\n## Next")).toEqual([
      { kind: "heading", level: 1, text: "Title" },
      { kind: "paragraph", text: "One two" },
      { kind: "list", items: ["a", "b"] },
      { kind: "heading", level: 2, text: "Next" },
    ]);
  });

  it("addresses a runbook by its encoded id and a run by query", () => {
    expect(runbookPath("docs:a b")).toBe("/agents/runbooks/docs%3Aa%20b");
    expect(runbookPath("docs:x", "run-1")).toBe("/agents/runbooks/docs%3Ax?run=run-1");
  });

  it("shows a step waiting on its plan as pending", () => {
    expect(pillStateOf(blank(0, "plan_change", { state: "waiting-plan" }))).toBe("pending");
    expect(pillStateOf(blank(0, "get_vm", { state: "succeeded" }))).toBe("succeeded");
  });
});

describe("Agents page runbooks", () => {
  it("lists each runbook as one line: title, whether it runs from here in words, last run", async () => {
    mount("/agents#runbooks", fakeApi());
    const list = await screen.findByRole("list", { name: "Runbooks" });
    const row = within(list).getAllByRole("listitem")[0] as HTMLElement;
    expect(within(row).getByRole("link", { name: RUNBOOK.title }).getAttribute("href")).toBe(
      `/agents/runbooks/${encodeURIComponent(ID)}`,
    );
    expect(within(row).getByText("Can be run from here, 1 step cannot run")).toBeTruthy();
    expect(within(row).getByText("never")).toBeTruthy();
    expect(within(row).queryByText(/snapshot-vm\.md/)).toBeNull();
  });
});

describe("Runbook page", () => {
  it("renders prose, runnable steps and the invalid step with its reason", async () => {
    mount(`/agents/runbooks/${encodeURIComponent(ID)}`, fakeApi());
    expect(await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 })).toBeTruthy();
    const steps = document.querySelectorAll("[data-slot=runbook-step]");
    expect(steps).toHaveLength(3);
    expect(screen.getByText(/This step cannot run: unknown tool "nope"/)).toBeTruthy();
    expect(screen.getByText("proposes a plan")).toBeTruthy();
    expect(screen.getByText("This runbook has not been run yet.")).toBeTruthy();
  });

  it("starts a run from the dialog, runs a read step, previews and confirms the write, then waits for the plan", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount(`/agents/runbooks/${encodeURIComponent(ID)}`, api);
    await user.click(await screen.findByRole("button", { name: "Run" }));
    const form = await screen.findByRole("form", { name: "Run runbook" });
    await user.type(within(form).getByLabelText("entity"), "vm:9004");
    expect((within(form).getByLabelText("snapshot") as HTMLInputElement).value).toBe(
      "runbook-snapshot",
    );
    await user.click(within(form).getByRole("button", { name: "Start run" }));
    await waitFor(() =>
      expect(api.calls.some((c) => c.method === "POST" && c.path === "/api/runbooks/runs")).toBe(
        true,
      ),
    );
    expect(
      api.calls.find((c) => c.path === "/api/runbooks/runs" && c.method === "POST")?.body,
    ).toEqual({
      runbookId: ID,
      params: { entity: "vm:9004", snapshot: "runbook-snapshot" },
    });

    await user.click(await screen.findByRole("button", { name: "Run step" }));
    const first = document.querySelectorAll("[data-slot=runbook-step]")[0] as HTMLElement;
    await waitFor(() => expect(first.getAttribute("data-state")).toBe("succeeded"));
    expect(within(first).getByText("get_vm: 3 fields returned")).toBeTruthy();

    // The write previews first; nothing is made until it is confirmed.
    const second = document.querySelectorAll("[data-slot=runbook-step]")[1] as HTMLElement;
    await user.click(within(second).getByRole("button", { name: "Run step" }));
    expect(await within(second).findByText("Propose a plan for snapshot.create.")).toBeTruthy();
    expect(second.getAttribute("data-state")).toBe("pending");
    await user.click(within(second).getByRole("button", { name: "Confirm and propose the plan" }));
    await waitFor(() => expect(second.getAttribute("data-state")).toBe("waiting-plan"));
    const link = within(second).getByRole("link", { name: "Open the plan to approve it" });
    expect(link.getAttribute("href")).toContain("/plans/");
  });

  it("flags a document that changed since the run started and keeps the pinned steps", async () => {
    const api = fakeApi({ run: freshRun(), currentVersion: "v2" });
    mount(
      `/agents/runbooks/${encodeURIComponent(ID)}?run=${encodeURIComponent(freshRun().id)}`,
      api,
    );
    const banner = await screen.findByRole("status");
    expect(banner.textContent).toMatch(/document changed since this run started/);
    expect(screen.getByText(/pinned to version/)).toBeTruthy();
  });
});

const COMMAND_CELL = {
  ...cell(0, "", "change"),
  tool: null,
  input: null,
  kind: "command" as const,
  host: "{{entity}}",
  timeoutSec: 30,
  title: "Check uptime",
};
const COMMAND_RUNBOOK: RunbookView = {
  ...RUNBOOK,
  segments: [{ kind: "cell", cell: COMMAND_CELL as never }],
  runnableSteps: 1,
  invalidSteps: 0,
};

describe("Runbook page command steps", () => {
  const path = `/agents/runbooks/${encodeURIComponent(ID)}`;
  it("shows a command step with its host and says when host commands are off", async () => {
    mount(path, fakeApi({ runbook: { ...COMMAND_RUNBOOK, hostCommands: "off" } }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(document.querySelector("[data-slot=command-host]")?.textContent).toContain("{{entity}}");
    expect(document.querySelector("[data-slot=host-commands-off]")?.textContent).toMatch(/off/i);
  });

  it("shows the output panels with the exit code once a command step has run", async () => {
    const step = blank(0, null, {
      state: "succeeded",
      kind: "command",
      host: "vm:9004",
      account: "ip-runbook",
      exitCode: 0,
      durationMs: 12,
      stdout: " 10:00 up 3 days, load average: 0.10",
      stderr: "",
      outputTruncated: false,
    } as never);
    const run = freshRun({ steps: [step], nextStep: null, state: "finished" as never });
    mount(`${path}?run=${encodeURIComponent(run.id)}`, fakeApi({ run, runbook: COMMAND_RUNBOOK }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(document.querySelector("[data-slot=exit-code]")?.textContent).toContain("0");
    expect(document.querySelector("[data-slot=output-stdout]")?.textContent).toContain(
      "load average",
    );
  });

  it("links to Settings, Host access when the host has no runbook account", async () => {
    const step = blank(0, null, {
      kind: "command",
      host: "vm:9004",
      blocked: "no runbook account on this host, set it up in Settings › Host access",
    } as never);
    const run = freshRun({ steps: [step], nextStep: 0 });
    mount(`${path}?run=${encodeURIComponent(run.id)}`, fakeApi({ run, runbook: COMMAND_RUNBOOK }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    const note = document.querySelector("[data-slot=command-blocked]") as HTMLElement;
    expect(note.querySelector("a")?.getAttribute("href")).toBe("/settings");
  });
});

describe("Docs tab", () => {
  it("offers Run only where a runbook has runnable steps, and fills entity", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/docs-tab", api);
    const list = await screen.findByRole("list", { name: "Runbooks" });
    expect(within(list).getAllByRole("button", { name: /^Run / })).toHaveLength(1);
    expect(within(list).getByText("no runnable steps")).toBeTruthy();
    await user.click(within(list).getByRole("button", { name: `Run ${RUNBOOK.title}` }));
    const form = await screen.findByRole("form", { name: "Run runbook" });
    expect((within(form).getByLabelText("entity") as HTMLInputElement).value).toBe("vm:9004");
  });
});
