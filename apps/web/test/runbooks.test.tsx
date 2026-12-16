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
  /** Other runs of the runbook, newest after `run`. */
  others: RunbookRunView[];
  runbook?: RunbookView;
  currentVersion: string;
  /** A confirmed write waits for its plan (the default) or finishes at once. */
  confirmWaits: boolean;
  calls: { method: string; path: string; body: unknown }[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const isWrite = (s: RunbookStepView) => s.effect === "change" || s.effect === "record";

// The server's step loop, in small: run the step, and with `toNextWrite` run on through reads.
function stepLoop(
  api: Api,
  body: { step?: number; confirm?: boolean; toNextWrite?: boolean },
): { run: RunbookRunView; preview: unknown } {
  let r = api.run as RunbookRunView;
  const nextOf = (run: RunbookRunView) =>
    run.steps.find((s) => s.state === "pending" && !s.invalid)?.index ?? null;
  let idx = body.step ?? r.nextStep;
  while (idx !== null) {
    const step = r.steps[idx] as RunbookStepView;
    if (isWrite(step) && body.confirm !== true) {
      return {
        run: r,
        preview: {
          operation: step.tool ?? "",
          summary: "Propose a plan for snapshot.create.",
          effect: "change",
          records: [],
          reasonRequired: false,
        },
      };
    }
    const waits = isWrite(step) && api.confirmWaits;
    const steps = r.steps.map((s) =>
      s.index !== idx
        ? s
        : waits
          ? {
              ...s,
              state: "waiting-plan" as const,
              planId: "urn:infra-plane:plan:00000000-0000-4000-8000-0000000000aa",
              planState: "pending",
              summary: "Proposed a plan (plan_change).",
              raw: "{}",
            }
          : {
              ...s,
              state: "succeeded" as const,
              startedAt: at,
              finishedAt: at,
              summary: `${s.tool}: 3 fields returned`,
              raw: '{"vmid": 9004}',
            },
    );
    const open = steps.some(
      (s) => (s.state === "pending" && !s.invalid) || s.state === "waiting-plan",
    );
    r = {
      ...r,
      steps,
      state: open ? "open" : "finished",
      finishedAt: open ? null : at,
      nextStep: nextOf({ ...r, steps }),
    };
    api.run = r;
    if (waits || body.toNextWrite !== true || r.nextStep === null) break;
    if (isWrite(r.steps[r.nextStep] as RunbookStepView)) break;
    idx = r.nextStep;
  }
  return { run: r, preview: null };
}

function fakeApi(over: Partial<Api> = {}): Api & { fetch: typeof fetch } {
  const api: Api = {
    run: null,
    others: [],
    currentVersion: "v1",
    confirmWaits: true,
    calls: [],
    ...over,
  };
  const all = () => (api.run ? [api.run, ...api.others] : api.others);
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
        runs: all().map((r) => ({
          ...r,
          currentVersion: api.currentVersion,
          documentChanged: api.currentVersion !== r.version,
        })),
      });
    }
    if (path === "/api/runbooks/runs" && method === "POST") {
      api.run = freshRun({ params: body.params });
      return json(api.run, 201);
    }
    const step = /^\/api\/runbooks\/runs\/[^/]+\/step$/.exec(path);
    if (step && api.run) return json(stepLoop(api, body));
    const one = /^\/api\/runbooks\/runs\/([^/]+)$/.exec(path);
    const found = one ? all().find((r) => r.id === decodeURIComponent(one[1] as string)) : null;
    if (found) {
      return json({
        ...found,
        currentVersion: api.currentVersion,
        documentChanged: api.currentVersion !== found.version,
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

const PATH = `/agents/runbooks/${encodeURIComponent(ID)}`;
const rows = () => Array.from(document.querySelectorAll<HTMLElement>("[data-slot=runbook-step]"));
const toggle = (row: HTMLElement) => within(row).getAllByRole("button")[0] as HTMLElement;
const OLD_BUTTONS = [/^Run step/, /Run to next write/, /^Run$/];

describe("Runbook page", () => {
  it("is a brief: crumbs, the title, one muted line, the intro and the start block", async () => {
    mount(PATH, fakeApi());
    expect(await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 })).toBeTruthy();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Automation" }).getAttribute("href")).toBe(
      "/agents",
    );
    expect(within(crumbs).getByRole("link", { name: "Runbooks" }).getAttribute("href")).toBe(
      "/agents#runbooks",
    );
    const brief = document.querySelector("[data-slot=runbook-brief]") as HTMLElement;
    expect(brief.textContent).toContain("3 steps: 1 read, 1 change something");
    expect(brief.textContent).toContain("1 step cannot run");
    // The source, locator and version leave the head: they are on the About tab.
    expect(brief.textContent).not.toContain("runbooks/snapshot-vm.md");
    const start = document.querySelector("[data-slot=start-block]") as HTMLElement;
    expect(start.textContent).toContain(
      "This run reads once on its own and stops at 1 step that changes something for your approval.",
    );
    expect(within(start).getByRole("button", { name: "Start the run" })).toBeTruthy();
    expect(screen.getAllByText("Read first, then snapshot.").length).toBeGreaterThan(0);
    // No choice about approving once: that is a later card.
    expect(screen.queryByText(/approve once/i)).toBeNull();
  });

  it("has no Run step, Run step K, Run to next write or Run button anywhere", async () => {
    const api = fakeApi({ run: freshRun() });
    mount(`${PATH}?run=${encodeURIComponent(freshRun().id)}`, api);
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    for (const name of OLD_BUTTONS) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("offers Steps (count), About this runbook and Earlier runs (count) as tabs, Steps selected", async () => {
    mount(PATH, fakeApi());
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    const tabs = screen.getByRole("tablist", { name: "Runbook detail" });
    const [steps, about, earlier] = within(tabs).getAllByRole("tab");
    expect(steps?.textContent).toBe("Steps3");
    expect(steps?.getAttribute("aria-selected")).toBe("true");
    expect(about?.textContent).toBe("About this runbook");
    expect(earlier?.textContent).toBe("Earlier runs0");
  });

  it("shows steps one line each, and only a step opens in place", async () => {
    const user = userEvent.setup();
    mount(PATH, fakeApi());
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(rows()).toHaveLength(3);
    const first = rows()[0] as HTMLElement;
    expect(first.textContent).toContain("Step 1 title");
    expect(first.textContent).toContain("reads");
    expect(rows()[1]?.textContent).toContain("needs your approval");
    expect(rows()[2]?.textContent).toContain("cannot run");
    expect(toggle(first).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/This step cannot run: unknown tool "nope"/)).toBeNull();
    await user.click(toggle(rows()[2] as HTMLElement));
    expect(toggle(rows()[2] as HTMLElement).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/This step cannot run: unknown tool "nope"/)).toBeTruthy();
  });

  it("puts the document's text, source, locator and version on the About tab", async () => {
    const user = userEvent.setup();
    mount(PATH, fakeApi());
    await user.click(await screen.findByRole("tab", { name: "About this runbook" }));
    const panel = screen.getByRole("tabpanel", { name: "About this runbook" });
    expect(within(panel).getByText("Snapshot a VM")).toBeTruthy();
    expect(panel.textContent).toContain("runbooks/snapshot-vm.md");
    expect(panel.textContent).toContain("v1");
    expect(panel.textContent).toMatch(/host commands/i);
  });

  it("starts a run from the dialog, then runs the reads on its own up to the next write", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount(PATH, api);
    await user.click(await screen.findByRole("button", { name: "Start the run" }));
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
    // No click on a step: the read ran and the run stopped at the write.
    const band = await screen.findByText("Step 2 of 3 is waiting for you");
    expect(band).toBeTruthy();
    const stepCall = api.calls.find((c) => c.path.endsWith("/step"));
    expect(stepCall?.body).toEqual({ toNextWrite: true });
    await waitFor(() => expect(rows()[0]?.getAttribute("data-state")).toBe("succeeded"));
    expect(rows()[1]?.getAttribute("data-state")).toBe("pending");
  });

  it("starts at once, with no dialog, when the runbook has no parameters", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ runbook: { ...RUNBOOK, params: [] } });
    mount(PATH, api);
    await user.click(await screen.findByRole("button", { name: "Start the run" }));
    await waitFor(() =>
      expect(api.calls.some((c) => c.method === "POST" && c.path === "/api/runbooks/runs")).toBe(
        true,
      ),
    );
    expect(screen.queryByRole("form", { name: "Run runbook" })).toBeNull();
    await screen.findByText("Step 2 of 3 is waiting for you");
  });

  it("has no start button when no step can run", async () => {
    mount(PATH, fakeApi({ runbook: { ...RUNBOOK, runnableSteps: 0 } }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(screen.queryByRole("button", { name: "Start the run" })).toBeNull();
  });

  it("opens the waiting step, previews and confirms the write, then waits for the plan", async () => {
    const user = userEvent.setup();
    const run = freshRun({
      nextStep: 1,
      steps: freshRun().steps.map((s, i) =>
        i === 0 ? { ...s, state: "succeeded" as const, summary: "get_vm: 3 fields returned" } : s,
      ),
    });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, fakeApi({ run }));
    await screen.findByText("Step 2 of 3 is waiting for you");
    const second = rows()[1] as HTMLElement;
    expect(toggle(second).getAttribute("aria-expanded")).toBe("true");
    expect(toggle(rows()[0] as HTMLElement).getAttribute("aria-expanded")).toBe("false");
    // The write previews first; nothing is made until it is confirmed.
    await user.click(within(second).getByRole("button", { name: "Review this step" }));
    expect(await within(second).findByText("Propose a plan for snapshot.create.")).toBeTruthy();
    expect(second.getAttribute("data-state")).toBe("pending");
    await user.click(within(second).getByRole("button", { name: "Confirm and propose the plan" }));
    await waitFor(() => expect(second.getAttribute("data-state")).toBe("waiting-plan"));
    const link = within(second).getByRole("link", { name: "Open the plan to approve it" });
    expect(link.getAttribute("href")).toContain("/plans/");
  });

  it("runs the reads that follow a step on its own once the step succeeds", async () => {
    const user = userEvent.setup();
    const steps = [
      blank(0, "plan_change"),
      blank(1, "get_vm"),
      blank(2, "get_vm"),
      blank(3, "plan_change"),
    ];
    const run = freshRun({ steps, nextStep: 0 });
    const runbook: RunbookView = {
      ...RUNBOOK,
      segments: [
        { kind: "cell", cell: cell(0, "plan_change", "change") },
        { kind: "cell", cell: cell(1, "get_vm", "read") },
        { kind: "cell", cell: cell(2, "get_vm", "read") },
        { kind: "cell", cell: cell(3, "plan_change", "change") },
      ],
    };
    const api = fakeApi({ run, runbook, confirmWaits: false });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, api);
    await screen.findByText("Step 1 of 4 is waiting for you");
    await user.click(
      within(rows()[0] as HTMLElement).getByRole("button", { name: "Review this step" }),
    );
    await user.click(await screen.findByRole("button", { name: "Confirm and propose the plan" }));
    await screen.findByText("Step 4 of 4 is waiting for you");
    const stepCalls = api.calls.filter((c) => c.path.endsWith("/step")).map((c) => c.body);
    expect(stepCalls).toEqual([{ step: 0 }, { step: 0, confirm: true }, { toNextWrite: true }]);
    expect(rows().map((r) => r.getAttribute("data-state"))).toEqual([
      "succeeded",
      "succeeded",
      "succeeded",
      "pending",
    ]);
  });

  it("does not run on after a read fails", async () => {
    const user = userEvent.setup();
    const run = freshRun({
      nextStep: 0,
      steps: [
        blank(0, "get_vm", { state: "failed", errorMessage: "VM 9004 not found" }),
        blank(1, "get_vm"),
      ],
    });
    const api = fakeApi({ run });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, api);
    await screen.findByText("Step 1 of 2 is waiting for you");
    expect(rows()[0]?.getAttribute("data-state")).toBe("failed");
    expect(screen.getByText(/VM 9004 not found/)).toBeTruthy();
    expect(api.calls.some((c) => c.path.endsWith("/step"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Retry this step" }));
    await waitFor(() => expect(api.calls.some((c) => c.path.endsWith("/step"))).toBe(true));
  });

  it("shows an open run's band, with a Continue link, when no run is selected", async () => {
    const run = freshRun({ nextStep: 1 });
    mount(PATH, fakeApi({ run }));
    const band = (await screen.findByText("Step 2 of 3 is waiting for you")).closest(
      "[data-slot=run-band]",
    ) as HTMLElement;
    expect(band.textContent).toContain("steps that only read ran on their own");
    expect(within(band).getByRole("link", { name: "Continue" }).getAttribute("href")).toBe(
      `${PATH}?run=${encodeURIComponent(run.id)}`,
    );
    expect(screen.queryByRole("button", { name: "Start the run" })).toBeNull();
  });

  it("asks to continue the open run before starting a second one", async () => {
    const user = userEvent.setup();
    const open = freshRun({ nextStep: 1 });
    const finished = freshRun({
      id: "urn:infra-plane:runbook-run:00000000-0000-4000-8000-000000000002",
      state: "finished" as const,
      finishedAt: at,
      nextStep: null,
      steps: [blank(0, "get_vm", { state: "succeeded" })],
    });
    const api = fakeApi({ run: open, others: [finished] });
    const router = mount(`${PATH}?run=${encodeURIComponent(finished.id)}`, api);
    await screen.findByText(/Run finished\./);
    await user.click(screen.getByRole("button", { name: "Start another run" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(
      "A run of this runbook is open: step 2 of 3 waits for you. Continue it?",
    );
    expect(api.calls.some((c) => c.method === "POST" && c.path === "/api/runbooks/runs")).toBe(
      false,
    );
    await user.click(within(dialog).getByRole("button", { name: "Continue the open run" }));
    await waitFor(() =>
      expect(router.state.location.search).toBe(`?run=${encodeURIComponent(open.id)}`),
    );
    expect(api.calls.some((c) => c.method === "POST" && c.path === "/api/runbooks/runs")).toBe(
      false,
    );
  });

  it("starts a new run from the guard when asked to", async () => {
    const user = userEvent.setup();
    const open = freshRun({ nextStep: 1 });
    const finished = freshRun({
      id: "urn:infra-plane:runbook-run:00000000-0000-4000-8000-000000000002",
      state: "finished" as const,
      finishedAt: at,
      nextStep: null,
      steps: [blank(0, "get_vm", { state: "succeeded" })],
    });
    const api = fakeApi({ run: open, others: [finished], runbook: { ...RUNBOOK, params: [] } });
    mount(`${PATH}?run=${encodeURIComponent(finished.id)}`, api);
    await user.click(await screen.findByRole("button", { name: "Start another run" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Start a new run" }));
    await waitFor(() =>
      expect(api.calls.some((c) => c.method === "POST" && c.path === "/api/runbooks/runs")).toBe(
        true,
      ),
    );
  });

  it("shows a finished run's band: steps done, when it started, how long, and any skipped step", async () => {
    const run = freshRun({
      state: "finished" as const,
      startedAt: "2026-12-11T10:00:00.000Z",
      finishedAt: "2026-12-11T10:04:00.000Z",
      nextStep: null,
      steps: [
        blank(0, "get_vm", { state: "succeeded" }),
        blank(1, "plan_change", { state: "skipped", skipReason: "volumes held the space" }),
      ],
    });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, fakeApi({ run }));
    const band = (await screen.findByText(/Run finished\./)).closest(
      "[data-slot=run-band]",
    ) as HTMLElement;
    expect(band.textContent).toContain("Run finished. 2 of 2 steps done.");
    expect(band.textContent).toContain("took 4m");
    expect(band.textContent).toContain("Skipped: Step 2 title");
  });

  it("lists earlier runs, one line each, linking to the run", async () => {
    const user = userEvent.setup();
    const open = freshRun({ nextStep: 1 });
    const finished = freshRun({
      id: "urn:infra-plane:runbook-run:00000000-0000-4000-8000-000000000002",
      state: "finished" as const,
      finishedAt: at,
      nextStep: null,
      steps: [
        blank(0, "get_vm", { state: "succeeded" }),
        blank(1, "get_vm", { state: "skipped", skipReason: "no need" }),
      ],
    });
    mount(PATH, fakeApi({ run: open, others: [finished] }));
    const tab = await screen.findByRole("tab", { name: /Earlier runs/ });
    expect(tab.textContent).toBe("Earlier runs2");
    await user.click(tab);
    const list = screen.getByRole("list", { name: "Earlier runs" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("open, step 2 waits");
    expect(items[1]?.textContent).toContain("finished, 2 of 2 steps");
    expect(items[1]?.textContent).toContain("step 2 skipped");
    expect(
      within(items[1] as HTMLElement)
        .getByRole("link")
        .getAttribute("href"),
    ).toBe(`${PATH}?run=${encodeURIComponent(finished.id)}`);
  });

  it("flags a document that changed since the run started and keeps the pinned steps", async () => {
    const api = fakeApi({ run: freshRun(), currentVersion: "v2" });
    mount(`${PATH}?run=${encodeURIComponent(freshRun().id)}`, api);
    const note = await screen.findByRole("status");
    expect(note.textContent).toMatch(/document changed since this run started/);
    expect(note.textContent).toMatch(/pinned to version/);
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
  it("says so in the start block when host commands are off", async () => {
    mount(PATH, fakeApi({ runbook: { ...COMMAND_RUNBOOK, hostCommands: "off" } }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(document.querySelector("[data-slot=host-commands-off]")?.textContent).toMatch(/off/i);
    expect(document.querySelector("[data-slot=start-block]")?.textContent).toContain(
      "stops at 1 command for your approval",
    );
  });

  it("shows a command step's host and text when its row opens", async () => {
    const user = userEvent.setup();
    mount(PATH, fakeApi({ runbook: COMMAND_RUNBOOK }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    await user.click(toggle(rows()[0] as HTMLElement));
    expect(document.querySelector("[data-slot=command-host]")?.textContent).toContain("{{entity}}");
  });

  it("keeps the output of a finished command step in the row, behind an Output disclosure", async () => {
    const user = userEvent.setup();
    const step = blank(0, null, {
      state: "succeeded",
      kind: "command",
      host: "vm:9004",
      account: "ip-runbook",
      exitCode: 0,
      durationMs: 800,
      stdout: " 10:00 up 3 days, load average: 0.10",
      stderr: "",
      outputTruncated: false,
    } as never);
    const run = freshRun({ steps: [step], nextStep: null, state: "finished" as never });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, fakeApi({ run, runbook: COMMAND_RUNBOOK }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    const row = rows()[0] as HTMLElement;
    expect(row.textContent).toContain("0.8 s");
    await user.click(toggle(row));
    const output = within(row).getByRole("button", { name: /Output/ });
    expect(output.getAttribute("aria-expanded")).toBe("false");
    expect(output.textContent).toContain("exit code 0 · 0.8 s");
    await user.click(output);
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
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, fakeApi({ run, runbook: COMMAND_RUNBOOK }));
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

  it("runs the leading reads of a run started from the Docs tab, too", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    mount("/docs-tab", api);
    const list = await screen.findByRole("list", { name: "Runbooks" });
    await user.click(within(list).getByRole("button", { name: `Run ${RUNBOOK.title}` }));
    const form = await screen.findByRole("form", { name: "Run runbook" });
    await user.click(within(form).getByRole("button", { name: "Start run" }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.path.endsWith("/step"))?.body).toEqual({ toNextWrite: true }),
    );
  });
});
