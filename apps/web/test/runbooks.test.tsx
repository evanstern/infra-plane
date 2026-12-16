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
import { pillStateOf, planMatchesPreview, proseBlocks, runbookPath } from "../app/lib/runbooks";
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
    input:
      tool === "plan_change"
        ? { action: "snapshot.create", vmid: 9004, params: { name: "runbook-snapshot" } }
        : { vmid: 9004 },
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
  approval: null,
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
  /** Plans the fake gate holds, by id (spec 153). */
  plans: Record<string, Record<string, unknown>>;
  /** Makes the plan a confirmed write proposes; default: a plan matching the step. */
  planFor?: (step: RunbookStepView, planId: string) => Record<string, unknown>;
  /** The apply call is refused with this message. */
  applyRefusal?: string;
  calls: { method: string; path: string; body: unknown }[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const isWrite = (s: RunbookStepView) => s.effect === "change" || s.effect === "record";

// The server's step loop, in small: run the step, and with `toNextWrite` run on through reads.
function stepLoop(
  api: Api,
  body: { step?: number; confirm?: boolean; toNextWrite?: boolean; useRunApproval?: boolean },
): { run: RunbookRunView; preview: unknown } {
  let r = api.run as RunbookRunView;
  const nextOf = (run: RunbookRunView) =>
    run.steps.find((s) => s.state === "pending" && !s.invalid)?.index ?? null;
  let idx = body.step ?? r.nextStep;
  // ADR-0131: with the operator's press, a command the run approval covers runs without a plan press.
  const coveredAt = (i: number) =>
    body.useRunApproval === true &&
    r.approval?.state === "live" &&
    r.approval.covers.some((c) => c.step === i);
  while (idx !== null) {
    const step = r.steps[idx] as RunbookStepView;
    if (coveredAt(idx)) {
      const steps = r.steps.map((s) =>
        s.index !== idx
          ? s
          : ({
              ...s,
              state: "succeeded" as const,
              planId: `urn:infra-plane:plan:00000000-0000-4000-8000-0000000000b${idx}`,
              planState: "applied",
              approvedWithRun: r.approval?.at ?? null,
              exitCode: 0,
              durationMs: 800,
              stdout: `output ${idx + 1}`,
              stderr: "",
              command: null,
            } as RunbookStepView),
      );
      const open = steps.some((s) => s.state === "pending" && !s.invalid);
      r = {
        ...r,
        steps,
        state: open ? "open" : "finished",
        finishedAt: open ? null : at,
        nextStep: steps.find((s) => s.state === "pending" && !s.invalid)?.index ?? null,
      };
      api.run = r;
      if (body.toNextWrite !== true || r.nextStep === null) break;
      idx = r.nextStep;
      continue;
    }
    if (isWrite(step) && body.confirm !== true) {
      return {
        run: r,
        preview: {
          operation: step.tool ?? "",
          summary: "Propose a plan for snapshot.create.",
          effect: "change",
          records: [],
          reasonRequired: false,
          ...(step.kind === "command"
            ? {
                command: {
                  host: step.host,
                  account: "ip-runbook",
                  timeoutSec: 30,
                  text: String(step.input?.command ?? ""),
                },
              }
            : {}),
        },
      };
    }
    const waits = isWrite(step) && api.confirmWaits;
    const planId = `urn:infra-plane:plan:00000000-0000-4000-8000-0000000000a${idx}`;
    if (waits) api.plans[planId] = (api.planFor ?? defaultPlanFor)(step, planId);
    const steps = r.steps.map((s) =>
      s.index !== idx
        ? s
        : waits
          ? {
              ...s,
              state: "waiting-plan" as const,
              planId,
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

const PLAN_AT = "2026-12-11T10:30:00.000Z";

/** A plan the gate would hold for a confirmed step: a host.command plan, or a snapshot plan. */
function defaultPlanFor(step: RunbookStepView, planId: string): Record<string, unknown> {
  const base = {
    id: planId,
    version: 1,
    createdAt: at,
    requestedBy: OPERATOR,
    steps: [],
    destructive: false,
    expectedResult: "",
    status: "pending",
    expiresAt: PLAN_AT,
    updatedAt: at,
    approvalId: null,
    outcome: null,
    outcomeMessage: null,
    approval: null,
    trail: [],
  };
  if (step.kind === "command") {
    return {
      ...base,
      action: "host.command",
      vmid: 9004,
      target: {
        kind: "host-command",
        entity: step.host,
        account: "ip-runbook",
        runId: "r",
        stepIndex: step.index,
        name: "demo",
        vmid: 9004,
      },
      params: {
        command: String(step.input?.command ?? ""),
        timeoutSec: 30,
        runId: "r",
        stepIndex: step.index,
      },
      fingerprint: {
        commandSha256: "abc",
        timeoutSec: 30,
        account: "ip-runbook",
        accountPresent: true,
        targetCounter: 0,
      },
    };
  }
  return {
    ...base,
    action: "snapshot.create",
    vmid: 9004,
    target: { adapter: "fake", node: "node-b", vmid: 9004, name: "demo-off" },
    params: { name: "runbook-snapshot" },
    fingerprint: {
      status: "stopped",
      node: "node-b",
      name: "demo-off",
      lock: null,
      configDigest: null,
      targetCounter: 0,
      snapshotPresent: null,
    },
  };
}

/** What applying a plan does to the run: the step it belongs to succeeds (a command exits 0). */
function settleStepOf(api: Api, planId: string): void {
  if (!api.run) return;
  const steps = api.run.steps.map((s) =>
    s.planId !== planId
      ? s
      : ({
          ...s,
          state: "succeeded" as const,
          planState: "applied",
          startedAt: at,
          finishedAt: at,
          ...(s.kind === "command"
            ? { exitCode: 0, durationMs: 800, stdout: " 10:00 up 3 days", stderr: "" }
            : {}),
        } as RunbookStepView),
  );
  const open = steps.some(
    (s) => (s.state === "pending" && !s.invalid) || s.state === "waiting-plan",
  );
  api.run = {
    ...api.run,
    steps,
    state: open ? "open" : "finished",
    finishedAt: open ? null : at,
    nextStep: steps.find((s) => s.state === "pending" && !s.invalid)?.index ?? null,
  };
}

function fakeApi(over: Partial<Api> = {}): Api & { fetch: typeof fetch } {
  const api: Api = {
    run: null,
    others: [],
    currentVersion: "v1",
    confirmWaits: true,
    plans: {},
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
    if (/^\/api\/runbooks\/runs\/[^/]+\/approval$/.test(path) && api.run) {
      const shown = (body as { fingerprints: { step: number }[] }).fingerprints;
      api.run = {
        ...api.run,
        approval: {
          id: "urn:infra-plane:run-approval:00000000-0000-4000-8000-000000000001",
          by: { subject: "op-1", issuer: "https://issuer.example.internal", displayName: "Op" },
          at: "2026-12-11T10:05:00.000Z",
          expiresAt: "2026-12-11T10:20:00.000Z",
          covers: shown.map((f) => ({ step: f.step, fingerprint: "f".repeat(64) })),
          state: "live",
          endedReason: null,
        },
      };
      return json(api.run);
    }
    const step = /^\/api\/runbooks\/runs\/[^/]+\/step$/.exec(path);
    if (step && api.run) return json(stepLoop(api, body));
    const planCall = /^\/api\/plans\/([^/]+)(?:\/(approve|apply))?$/.exec(path);
    if (planCall) {
      const id = decodeURIComponent(planCall[1] as string);
      const plan = api.plans[id];
      if (!plan) return new Response("no", { status: 404 });
      if (planCall[2] === "approve") {
        api.plans[id] = { ...plan, status: "approved", version: (plan.version as number) + 1 };
      } else if (planCall[2] === "apply") {
        if (api.applyRefusal) {
          return json({ error: { code: "drift", message: api.applyRefusal } }, 409);
        }
        api.plans[id] = { ...plan, status: "applied", outcome: "succeeded" };
        settleStepOf(api, id);
      }
      return json(api.plans[id]);
    }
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

  it("opens the waiting step and shows its preview without a press", async () => {
    const run = freshRun({
      nextStep: 1,
      steps: freshRun().steps.map((s, i) =>
        i === 0 ? { ...s, state: "succeeded" as const, summary: "get_vm: 3 fields returned" } : s,
      ),
    });
    const api = fakeApi({ run });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, api);
    await screen.findByText("Step 2 of 3 is waiting for you");
    const second = rows()[1] as HTMLElement;
    expect(toggle(second).getAttribute("aria-expanded")).toBe("true");
    expect(toggle(rows()[0] as HTMLElement).getAttribute("aria-expanded")).toBe("false");
    expect(await within(second).findByText("Propose a plan for snapshot.create?")).toBeTruthy();
    expect(within(second).queryByRole("button", { name: "Review this step" })).toBeNull();
    expect(second.getAttribute("data-state")).toBe("pending");
    expect(api.calls.filter((c) => c.path.endsWith("/step")).map((c) => c.body)).toEqual([
      { step: 1 },
    ]);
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
    const api = fakeApi({ run, runbook });
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, api);
    await screen.findByText("Step 1 of 4 is waiting for you");
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    await screen.findByText("Step 4 of 4 is waiting for you");
    const stepCalls = api.calls.filter((c) => c.path.endsWith("/step")).map((c) => c.body);
    expect(stepCalls).toEqual([
      { step: 0 },
      { step: 0, confirm: true },
      { toNextWrite: true },
      { step: 3 },
    ]);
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

// Spec 153, ADR-0132: a runbook step shows its plan and is approved and run in place. ---------------

const cmdStep = (index: number, command: string, over: Partial<RunbookStepView> = {}) =>
  blank(index, null, {
    kind: "command",
    effect: "change",
    host: "vm:9004",
    input: { command, timeoutSec: 30 },
    command: {
      host: "vm:9004",
      account: "ip-runbook",
      timeoutSec: 30,
      text: command,
      commandSha256: `${index}`.repeat(64),
    },
    ...over,
  } as never);

const commandRun = (steps: RunbookStepView[], over: Partial<RunbookRunView> = {}) =>
  freshRun({ steps, nextStep: steps.findIndex((s) => s.state === "pending"), ...over });

const twoCommands: RunbookView = {
  ...RUNBOOK,
  segments: [
    { kind: "cell", cell: { ...COMMAND_CELL, index: 0, host: "vm:9004" } as never },
    { kind: "cell", cell: { ...COMMAND_CELL, index: 1, host: "vm:9004", title: "Df" } as never },
  ],
  runnableSteps: 2,
  invalidSteps: 0,
};

const pathsOf = (api: Api) =>
  api.calls.map(
    (c) =>
      `${c.method} ${c.path.replace(/urn(:|%3A)infra-plane(:|%3A)plan(:|%3A)[0-9a-f-]+/, "<plan>")}`,
  );
const mutations = (api: Api) => pathsOf(api).filter((p) => p.startsWith("POST /api/plans"));

describe("planMatchesPreview", () => {
  const preview = {
    operation: "host.command",
    summary: "",
    effect: "change" as const,
    records: [],
    reasonRequired: false,
    command: {
      host: "vm:9004",
      account: "ip-runbook",
      timeoutSec: 30,
      text: "uptime",
      commandSha256: null,
    },
  };
  const step = cmdStep(0, "uptime");
  const plan = (over: Record<string, unknown> = {}) =>
    ({ ...defaultPlanFor(step, "urn:infra-plane:plan:x"), ...over }) as never;

  it("matches a command plan with the same text, timeout, host and account", () => {
    expect(planMatchesPreview(preview, step, plan())).toBe(true);
  });
  it("refuses a command plan whose text, host, account or timeout differs", () => {
    const base = defaultPlanFor(step, "urn:infra-plane:plan:x") as {
      params: object;
      target: object;
    };
    expect(
      planMatchesPreview(preview, step, plan({ params: { ...base.params, command: "id" } })),
    ).toBe(false);
    expect(
      planMatchesPreview(preview, step, plan({ params: { ...base.params, timeoutSec: 600 } })),
    ).toBe(false);
    expect(
      planMatchesPreview(preview, step, plan({ target: { ...base.target, entity: "vm:9005" } })),
    ).toBe(false);
    expect(
      planMatchesPreview(preview, step, plan({ target: { ...base.target, account: "root" } })),
    ).toBe(false);
    expect(planMatchesPreview(preview, step, plan({ action: "snapshot.create" }))).toBe(false);
  });
  it("matches a tool plan with the same action, target and parameters", () => {
    const tool = blank(1, "plan_change");
    const p = { ...preview, command: null };
    const good = defaultPlanFor(tool, "urn:infra-plane:plan:y") as never;
    expect(planMatchesPreview(p, tool, good)).toBe(true);
    expect(
      planMatchesPreview(p, tool, { ...(good as object), action: "snapshot.delete" } as never),
    ).toBe(false);
    expect(planMatchesPreview(p, tool, { ...(good as object), vmid: 9005 } as never)).toBe(false);
    expect(
      planMatchesPreview(p, tool, { ...(good as object), params: { name: "other" } } as never),
    ).toBe(false);
  });
});

describe("Runbook step plan", () => {
  const open = (api: ReturnType<typeof fakeApi>) => {
    const run = api.run as RunbookRunView;
    mount(`${PATH}?run=${encodeURIComponent(run.id)}`, api);
  };

  it("shows the command's plan in the step without a press: text, where, as whom, buttons", async () => {
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime")]),
      runbook: COMMAND_RUNBOOK,
    });
    open(api);
    const row = (await waitFor(() => {
      const r = rows()[0] as HTMLElement;
      expect(within(r).getByText("Run this command on vm:9004?")).toBeTruthy();
      return r;
    })) as HTMLElement;
    expect(row.querySelector("[data-slot=command-text]")?.textContent).toBe("uptime");
    const plan = row.querySelector("[data-slot=step-plan]") as HTMLElement;
    expect(plan.textContent).toContain("Runs as");
    expect(plan.textContent).toContain("ip-runbook on vm:9004, stops after 30 s");
    expect(plan.textContent).toContain("Changes");
    expect(plan.textContent).toContain("Runs a command on the host");
    for (const name of ["Approve and run", "Approve only", "Skip this step"]) {
      expect(within(row).getByRole("button", { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
    expect(within(row).queryByRole("button", { name: "Review this step" })).toBeNull();
    // Nothing was proposed, approved or run by showing it.
    expect(api.calls.filter((c) => c.path.endsWith("/step")).map((c) => c.body)).toEqual([
      { step: 0 },
    ]);
    expect(mutations(api)).toEqual([]);
  });

  it("SC1: Approve and run proposes, approves and applies, then shows the output in the step", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ run: commandRun([cmdStep(0, "uptime")]), runbook: COMMAND_RUNBOOK });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    const row = rows()[0] as HTMLElement;
    await waitFor(() => expect(row.getAttribute("data-state")).toBe("succeeded"));
    expect(api.calls.filter((c) => c.path.endsWith("/step")).map((c) => c.body)).toEqual([
      { step: 0 },
      { step: 0, confirm: true },
    ]);
    expect(mutations(api)).toEqual([
      "POST /api/plans/<plan>/approve",
      "POST /api/plans/<plan>/apply",
    ]);
    const approveBody = api.calls.find((c) => c.path.endsWith("/approve"))?.body;
    expect(approveBody).toEqual({ planVersion: 1 });
    expect(row.querySelector("[data-slot=exit-code]")?.textContent).toContain("0");
    expect(row.querySelector("[data-slot=output-stdout]")?.textContent).toContain("up 3 days");
  });

  it("SC1: a two-command runbook runs start to finish without leaving the page", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime"), cmdStep(1, "df -h")]),
      runbook: twoCommands,
    });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    await waitFor(() => expect(rows()[0]?.getAttribute("data-state")).toBe("succeeded"));
    // The next command's plan shows on its own.
    await within(rows()[1] as HTMLElement).findByText("Run this command on vm:9004?");
    expect(rows()[1]?.querySelector("[data-slot=command-text]")?.textContent).toBe("df -h");
    await user.click(
      within(rows()[1] as HTMLElement).getByRole("button", { name: /^Approve and run/ }),
    );
    await waitFor(() => expect(rows()[1]?.getAttribute("data-state")).toBe("succeeded"));
    await waitFor(() =>
      expect(document.querySelector("[data-slot=run-band]")?.textContent).toMatch(/Run finished/),
    );
    expect(mutations(api)).toHaveLength(4);
    expect(Object.keys(api.plans)).toHaveLength(2);
  });

  it("SC3: a proposed plan that does not match the preview is not approved by the press", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime")]),
      runbook: COMMAND_RUNBOOK,
      planFor: (step, id) => {
        const p = defaultPlanFor(step, id) as { params: Record<string, unknown> };
        return { ...p, params: { ...p.params, command: "rm -rf /tmp/x" } };
      },
    });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    const row = rows()[0] as HTMLElement;
    expect(await within(row).findByText(/The plan differs from what was shown/)).toBeTruthy();
    expect(mutations(api)).toEqual([]);
    // The proposed plan's own text is shown, with its buttons.
    expect(row.querySelector("[data-slot=command-text]")?.textContent).toBe("rm -rf /tmp/x");
    expect(within(row).getByRole("button", { name: /^Approve and run/ })).toBeTruthy();
    expect(row.getAttribute("data-state")).toBe("waiting-plan");
  });

  it("SC4: a destructive plan offers no approve control in the step, only its plan page", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime")]),
      runbook: COMMAND_RUNBOOK,
      planFor: (step, id) => ({ ...defaultPlanFor(step, id), destructive: true }),
    });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    const row = rows()[0] as HTMLElement;
    expect(
      await within(row).findByText(
        "This plan deletes or replaces something. Approve it on its plan page.",
      ),
    ).toBeTruthy();
    expect(mutations(api)).toEqual([]);
    expect(within(row).queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(
      within(row)
        .getAllByRole("link", { name: /plan page/i })
        .some((a) => a.getAttribute("href")?.startsWith("/plans/")),
    ).toBe(true);
  });

  it("Approve only approves, then shows the band with Run now; Run now applies", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ run: commandRun([cmdStep(0, "uptime")]), runbook: COMMAND_RUNBOOK });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve only/ }));
    const row = rows()[0] as HTMLElement;
    expect(await within(row).findByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(mutations(api)).toEqual(["POST /api/plans/<plan>/approve"]);
    expect(within(row).queryByRole("button", { name: /^Approve/ })).toBeNull();
    await user.click(within(row).getByRole("button", { name: "Run now" }));
    await waitFor(() => expect(row.getAttribute("data-state")).toBe("succeeded"));
    expect(mutations(api)).toEqual([
      "POST /api/plans/<plan>/approve",
      "POST /api/plans/<plan>/apply",
    ]);
  });

  it("a refused apply leaves the band with the refusal's message", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime")]),
      runbook: COMMAND_RUNBOOK,
      applyRefusal: "the host changed after this plan was made",
    });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    const row = rows()[0] as HTMLElement;
    expect(await within(row).findByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(row.querySelector("[data-slot=run-refusal]")?.textContent).toContain(
      "the host changed after this plan was made",
    );
  });

  it("keeps the plan id, version, action and a link to the plan page as fine print", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ run: commandRun([cmdStep(0, "uptime")]), runbook: COMMAND_RUNBOOK });
    open(api);
    await user.click(await screen.findByRole("button", { name: /^Approve only/ }));
    const row = rows()[0] as HTMLElement;
    await within(row).findByText("Approved. Nothing has run yet.");
    const fine = row.querySelector("[data-slot=plan-fine-print]") as HTMLElement;
    expect(fine.textContent).toMatch(
      /^Plan urn:infra-plane:plan:.+, version 2, action host\.command\./,
    );
    expect(
      within(fine).getByRole("link", { name: "Open the plan page" }).getAttribute("href"),
    ).toContain("/plans/");
  });

  it("a plan approved on its own page shows the band in the step on load", async () => {
    const planId = "urn:infra-plane:plan:00000000-0000-4000-8000-0000000000a0";
    const step = cmdStep(0, "uptime", { state: "waiting-plan", planId, planState: "approved" });
    const api = fakeApi({
      run: commandRun([step], { nextStep: null }),
      runbook: COMMAND_RUNBOOK,
      plans: {
        [planId]: { ...defaultPlanFor(step, planId), status: "approved", version: 2 },
      },
    });
    open(api);
    const row = await waitFor(() => {
      expect(rows()).toHaveLength(1);
      return rows()[0] as HTMLElement;
    });
    expect(await within(row).findByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(within(row).queryByText("Open the plan to approve it")).toBeNull();
  });

  it("a pending plan found on load is shown with its buttons, so a half-done step can be finished", async () => {
    const user = userEvent.setup();
    const planId = "urn:infra-plane:plan:00000000-0000-4000-8000-0000000000a0";
    const step = cmdStep(0, "uptime", { state: "waiting-plan", planId, planState: "pending" });
    const api = fakeApi({
      run: commandRun([step], { nextStep: null }),
      runbook: COMMAND_RUNBOOK,
      plans: { [planId]: defaultPlanFor(step, planId) },
    });
    open(api);
    const row = await waitFor(() => {
      expect(rows()).toHaveLength(1);
      return rows()[0] as HTMLElement;
    });
    expect(await within(row).findByText("Run this command on vm:9004?")).toBeTruthy();
    await user.click(within(row).getByRole("button", { name: /^Approve and run/ }));
    await waitFor(() => expect(row.getAttribute("data-state")).toBe("succeeded"));
  });

  it("a failed command shows its output and stops", async () => {
    const step = cmdStep(0, "false", {
      state: "failed",
      exitCode: 1,
      stdout: "",
      stderr: "boom",
      errorMessage: "the command exited with code 1",
    } as never);
    const api = fakeApi({
      run: commandRun([step, cmdStep(1, "df -h")], { nextStep: 0 }),
      runbook: twoCommands,
    });
    open(api);
    const row = await waitFor(() => {
      expect(rows()).toHaveLength(2);
      return rows()[0] as HTMLElement;
    });
    expect(row.getAttribute("data-state")).toBe("failed");
    expect(row.querySelector("[data-slot=exit-code]")?.textContent).toContain("1");
    expect(within(row).getByRole("button", { name: "Retry this step" })).toBeTruthy();
  });

  it("skips a step with 'Skip this step' and a reason", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ run: commandRun([cmdStep(0, "uptime")]), runbook: COMMAND_RUNBOOK });
    open(api);
    await screen.findByText("Run this command on vm:9004?");
    await user.click(await screen.findByRole("button", { name: "Skip this step" }));
    expect(await screen.findByLabelText("Reason for skipping")).toBeTruthy();
  });
});

// Spec 154, ADR-0131: one approval for a run's commands. ----------------------------------------------

const noParams: RunbookView = { ...twoCommands, params: [] };

describe("Run approval", () => {
  const radios = () => screen.queryAllByRole("radio");

  it("SC2: two commands offer the two ways to approve at the start, the first chosen", async () => {
    mount(PATH, fakeApi({ runbook: noParams }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    const group = screen.getByRole("group", { name: "How to approve the commands" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(
      (within(group).getByRole("radio", { name: "Ask me at each command" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      within(group).getByRole("radio", { name: "Show me both commands now and approve once" }),
    ).toBeTruthy();
  });

  it("SC2: one command, or none, offers no choice", async () => {
    mount(PATH, fakeApi({ runbook: COMMAND_RUNBOOK }));
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(radios()).toHaveLength(0);
    cleanup();
    mount(PATH, fakeApi());
    await screen.findByRole("heading", { name: RUNBOOK.title, level: 1 });
    expect(radios()).toHaveLength(0);
  });

  it("starting with the first choice shows no commands to approve", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ runbook: noParams });
    mount(PATH, api);
    await user.click(await screen.findByRole("button", { name: "Start the run" }));
    await waitFor(() => expect(api.run).not.toBeNull());
    await screen.findByText(/is waiting for you/);
    expect(screen.queryByRole("button", { name: /^Approve these/ })).toBeNull();
  });

  it("SC7: choosing approve once shows every command in full before anything runs", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ runbook: noParams });
    const real = api.fetch;
    mount(PATH, api);
    void real;
    await user.click(
      await screen.findByRole("radio", { name: "Show me both commands now and approve once" }),
    );
    // The fake starts runs with the default steps; give it the two commands.
    const start = api.fetch;
    vi.stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await start(input, init);
      if (String(input) === "/api/runbooks/runs" && init?.method === "POST") {
        api.run = commandRun([cmdStep(0, "uptime"), cmdStep(1, "df -h")]);
        return json(api.run, 201);
      }
      return res;
    }) as typeof fetch);
    await user.click(screen.getByRole("button", { name: "Start the run" }));
    const offer = await screen.findByRole("region", { name: "Approve the commands" });
    const text = offer.textContent ?? "";
    expect(text).toContain("uptime");
    expect(text).toContain("df -h");
    expect(text).toContain("vm:9004");
    expect(text).toContain("ip-runbook");
    expect(text).toContain("30 s");
    expect(within(offer).getByRole("button", { name: "Approve these 2 commands" })).toBeTruthy();
    expect(within(offer).getByRole("button", { name: "Ask me at each instead" })).toBeTruthy();
    // Showing is not approving: no approval, no plan call, nothing run.
    expect(api.calls.some((c) => c.path.endsWith("/approval"))).toBe(false);
    expect(mutations(api)).toEqual([]);
    expect(api.calls.some((c) => (c.body as { useRunApproval?: boolean })?.useRunApproval)).toBe(
      false,
    );
  });

  const openOffer = (api: ReturnType<typeof fakeApi>) => {
    const run = api.run as RunbookRunView;
    mount(`${PATH}?run=${encodeURIComponent(run.id)}&approve=once`, api);
  };

  it("SC3: approving sends what was shown, then the band says what was approved and when", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime"), cmdStep(1, "df -h")]),
      runbook: noParams,
    });
    openOffer(api);
    await user.click(await screen.findByRole("button", { name: "Approve these 2 commands" }));
    const call = api.calls.find((c) => c.path.endsWith("/approval"));
    expect(call?.body).toEqual({
      fingerprints: [
        { step: 0, commandSha256: "0".repeat(64), host: "vm:9004", account: "ip-runbook" },
        { step: 1, commandSha256: "1".repeat(64), host: "vm:9004", account: "ip-runbook" },
      ],
    });
    const band = await waitFor(() => {
      const b = document.querySelector("[data-slot=run-band]") as HTMLElement;
      expect(b.textContent).toMatch(/You approved the 2 commands at /);
      return b;
    });
    expect(band.textContent).toContain("They run when their step is reached.");
    expect(screen.queryByRole("region", { name: "Approve the commands" })).toBeNull();
  });

  it("SC3: the operator's press runs both commands to the end without another approval", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime"), cmdStep(1, "df -h")]),
      runbook: noParams,
    });
    openOffer(api);
    await user.click(await screen.findByRole("button", { name: "Approve these 2 commands" }));
    await user.click(await screen.findByRole("button", { name: "Run the approved commands" }));
    await waitFor(() =>
      expect(document.querySelector("[data-slot=run-band]")?.textContent).toMatch(/Run finished/),
    );
    const step = api.calls.filter((c) => c.path.endsWith("/step")).map((c) => c.body);
    expect(step).toContainEqual({ toNextWrite: true, useRunApproval: true });
    expect(mutations(api)).toEqual([]);
    for (const row of rows()) {
      expect(row.getAttribute("data-state")).toBe("succeeded");
      expect(row.textContent).toMatch(/Approved with the run/);
      expect(within(row).getByRole("link", { name: /plan/i }).getAttribute("href")).toContain(
        "/plans/",
      );
    }
  });

  it("Ask me at each instead takes the offer away and approves nothing", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      run: commandRun([cmdStep(0, "uptime"), cmdStep(1, "df -h")]),
      runbook: noParams,
    });
    openOffer(api);
    await user.click(await screen.findByRole("button", { name: "Ask me at each instead" }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Approve the commands" })).toBeNull(),
    );
    expect(api.calls.some((c) => c.path.endsWith("/approval"))).toBe(false);
    // The step asks as usual.
    expect(await screen.findByRole("button", { name: /^Approve and run/ })).toBeTruthy();
  });

  it("a failed command says the approval ended and the next commands ask again", async () => {
    const approval = {
      id: "urn:infra-plane:run-approval:00000000-0000-4000-8000-000000000001",
      by: { subject: "op-1", issuer: "https://issuer.example.internal", displayName: "Op" },
      at: "2026-12-11T10:05:00.000Z",
      expiresAt: "2026-12-11T10:20:00.000Z",
      covers: [
        { step: 0, fingerprint: "f".repeat(64) },
        { step: 1, fingerprint: "f".repeat(64) },
      ],
      state: "ended" as const,
      endedReason:
        "Step 1 failed, so the approval for the rest of the commands has ended. The next commands ask you again.",
    };
    const api = fakeApi({
      run: commandRun(
        [
          cmdStep(0, "uptime", { state: "failed", exitCode: 2, errorCode: "exit.2" }),
          cmdStep(1, "df -h"),
        ],
        { approval, nextStep: 0 },
      ),
      runbook: noParams,
    });
    mount(`${PATH}?run=${encodeURIComponent((api.run as RunbookRunView).id)}`, api);
    await waitFor(() =>
      expect(document.querySelector("[data-slot=run-band]")?.textContent).toContain(
        "Step 1 failed, so the approval for the rest of the commands has ended.",
      ),
    );
    expect(screen.queryByRole("button", { name: "Run the approved commands" })).toBeNull();
  });
});
