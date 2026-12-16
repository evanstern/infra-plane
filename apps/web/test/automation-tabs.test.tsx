// Spec 151 T002: the Automation page is a Needs you list, then four tabs. Over a small fake of the
// runs, schedules, runbooks and reports APIs so the real client parses contract-shaped bodies.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as AgentsRoute from "../app/routes/agents";
import {
  createFakeSchedules,
  type FakeSchedules,
  NOW,
  schedule,
  run as scheduleRun,
} from "./schedules-fixture";

const iso = (s: number) => new Date(Date.UTC(2026, 11, 11, 10, 0, s)).toISOString();
const OPERATOR = { kind: "operator", subject: "op-1", issuer: "https://issuer.example.internal" };

const runRow = (id: string, task: string, state: string, over: Record<string, unknown> = {}) => ({
  id,
  runtimeId: "rt-1",
  runtimeName: "demo-agent",
  externalRef: null,
  task,
  contextIds: [],
  kind: "check",
  subject: null,
  hypotheses: [],
  runbooks: [],
  state,
  startedBy: OPERATOR,
  planIds: [],
  waitingOnPlanId: null,
  toolCalls: 3,
  eventsDropped: 0,
  result: null,
  createdAt: iso(0),
  updatedAt: iso(1),
  finishedAt: null,
  ...over,
});

const WAITING = runRow("run-wait", "Raise the memory of vm-example-02", "input-required", {
  waitingOnPlanId: "plan-example-1",
});
const DONE = runRow("run-done", "Check vm-example-01 for updates", "completed", {
  finishedAt: iso(5),
});

const FAILED_SCHEDULE = schedule({
  id: "schedule:bad",
  title: "Update check",
  lastRunId: "run:bad",
  lastRun: scheduleRun({
    id: "run:bad",
    scheduleId: "schedule:bad",
    state: "failed",
    summary: "vm-example-05 did not answer",
  }),
});
const OK_SCHEDULE = schedule({ id: "schedule:ok", title: "Nightly check" });

const REPORT = {
  id: "report:1",
  kind: "weekly-digest",
  period: { start: iso(0), end: iso(3600), timeZone: "UTC" },
  counts: [{ id: "failed", total: 2 }],
  headline: "Backup of vm-example-05 failed",
  model: null,
  note: null,
  createdAt: iso(10),
};

const rb = (id: string, title: string, runnableSteps: number, invalidSteps: number) => ({
  id,
  title,
  source: "docs",
  locator: `runbooks/${id}.md`,
  runnableSteps,
  invalidSteps,
  lastRun: null,
});
const RUNBOOKS = [
  rb("a", "Snapshot a VM", 3, 0),
  rb("b", "Renew a certificate by hand", 0, 0),
  rb("c", "A service is slow", 2, 2),
];

interface Over {
  runs: unknown[];
  schedules: FakeSchedules;
}

function Page() {
  const Component = AgentsRoute.default as React.ComponentType<{ loaderData: unknown }>;
  return <Component loaderData={useLoaderData()} />;
}

function mount(path: string, over: Partial<Over> = {}) {
  const sched = over.schedules ?? createFakeSchedules([OK_SCHEDULE], {});
  const runs = over.runs ?? [DONE];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const p = new URL(String(input), "http://localhost").pathname;
    const json = (b: unknown) => Response.json(b);
    if (p === "/api/agents/runs") return json({ runs, nextCursor: null });
    if (p === "/api/agents/runtimes") return json({ runtimes: [], kinds: [] });
    if (p === "/api/agents/reports") return json({ reports: [REPORT], nextCursor: null });
    if (p === "/api/runbooks") return json({ runbooks: RUNBOOKS, skipped: [] });
    return sched.fetch(input, init);
  });
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "agents",
            Component: Page,
            loader: AgentsRoute.clientLoader,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tab = (name: string | RegExp) => screen.findByRole("tab", { name });
const selected = () =>
  screen
    .getAllByRole("tab")
    .filter((t) => t.getAttribute("aria-selected") === "true")
    .map((t) => t.textContent?.replace(/\d.*$/, ""));

describe("Automation page tabs (spec 151)", () => {
  it("is one tablist of Runs, Schedules, Runbooks and Reports, opened on Runs (SC1)", async () => {
    mount("/agents");
    await tab("Runs");
    expect(
      within(screen.getByRole("tablist", { name: "Automation sections" }))
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["Runs", "Schedules", "Runbooks", "Reports"]);
    expect(selected()).toEqual(["Runs"]);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Check vm-example-01/ })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Automation sections" })).toBeNull();
  });

  it("shows Needs you with waiting runs and failed schedules, and a count on their tabs (SC2)", async () => {
    mount("/agents", {
      runs: [WAITING, DONE],
      schedules: createFakeSchedules([FAILED_SCHEDULE, OK_SCHEDULE], {}),
    });
    const needs = await screen.findByRole("region", { name: "Needs you" });
    expect(within(needs).getByRole("heading", { name: "Needs you" })).toBeTruthy();
    const items = within(needs).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const waiting = within(needs).getByRole("link", {
      name: /Raise the memory of vm-example-02 waits for you/,
    });
    expect(waiting.getAttribute("href")).toBe("/agents/runs/run-wait");
    const failed = within(needs).getByRole("link", { name: /Update check: last run failed/ });
    expect(failed.getAttribute("href")).toBe("/agents#schedule-schedule:bad");
    expect(await tab("Runs 1 need you")).toBeTruthy();
    expect(await tab("Schedules 1 need you")).toBeTruthy();
    expect(await tab("Reports")).toBeTruthy();
    expect(await tab("Runbooks")).toBeTruthy();
  });

  it("has no Needs you heading and no counts when nothing needs the operator (SC2)", async () => {
    mount("/agents");
    await tab("Runs");
    expect(screen.queryByText("Needs you")).toBeNull();
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
    expect(screen.queryByText(/need you/)).toBeNull();
  });

  it("selects the tab a hash names and moves focus to the panel heading (SC3)", async () => {
    for (const [hash, tabName, heading] of [
      ["#schedules", "Schedules", "Schedules"],
      ["#runbooks", "Runbooks", "Runbooks"],
      ["#reports", "Reports", "Reports"],
      ["#runs", "Runs", "Runs"],
    ] as const) {
      mount(`/agents${hash}`);
      await tab(tabName);
      await waitFor(() => expect(selected()).toEqual([tabName]));
      const h = await screen.findByRole("heading", { level: 2, name: heading });
      await waitFor(() => expect(document.activeElement).toBe(h));
      cleanup();
    }
  });

  it("selects Schedules and opens the form for ?new=schedule, and for a schedule anchor (SC3)", async () => {
    mount("/agents?new=schedule");
    expect(await screen.findByRole("form", { name: "New schedule" })).toBeTruthy();
    await waitFor(() => expect(selected()).toEqual(["Schedules"]));
    cleanup();
    mount("/agents#schedule-schedule:bad", {
      schedules: createFakeSchedules([FAILED_SCHEDULE], {}),
    });
    await waitFor(() => expect(selected()).toEqual(["Schedules"]));
  });

  it("follows a later hash change, and a chosen tab replaces the hash without moving focus (SC3)", async () => {
    const router = mount("/agents");
    await tab("Runs");
    await userEvent.click(await tab("Reports"));
    expect(selected()).toEqual(["Reports"]);
    expect(router.state.location.hash).toBe("#reports");
    expect(document.activeElement).toBe(await tab("Reports"));
    // replace, not push: one history entry back is where the page started
    expect(router.state.historyAction).toBe("REPLACE");
    await router.navigate("/agents#runbooks");
    await waitFor(() => expect(selected()).toEqual(["Runbooks"]));
  });

  it("leaves Agent keys as a quiet link at the foot of the page, not in the head (SC4)", async () => {
    mount("/agents");
    await tab("Runs");
    const link = screen.getByRole("link", { name: "Agent keys" });
    expect(link.getAttribute("href")).toBe("/agent-keys");
    const h1 = screen.getByRole("heading", { level: 1, name: "Automation" });
    expect(h1.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.closest("[role=tabpanel]")).toBeNull();
    expect(link.closest("[data-slot=agents-foot]")).toBeTruthy();
  });

  it("shows a run as one line: pill, what was asked, one fact, the agent and when (SC4)", async () => {
    mount("/agents", { runs: [WAITING] });
    const list = await screen.findByRole("list", { name: "Runs" });
    const row = within(list)
      .getByRole("link", { name: /Raise the memory/ })
      .closest("li") as HTMLElement;
    expect(row.querySelector("[data-slot=status-badge]")?.textContent).toBe("input required");
    expect(row.querySelector("[data-slot=actor-tag]")?.textContent).toContain("demo-agent");
    expect(within(row).getByText(/Waits for your approval/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Runs" })).toBeNull();
  });

  it("says in words whether a runbook can run from here and drops its source path (SC4)", async () => {
    mount("/agents#runbooks");
    const line = async (title: string) =>
      (await screen.findByRole("link", { name: title })).closest("li") as HTMLElement;
    expect(within(await line("Snapshot a VM")).getByText("Can be run from here")).toBeTruthy();
    expect(
      within(await line("Renew a certificate by hand")).getByText(
        "Read only, no steps run from here",
      ),
    ).toBeTruthy();
    expect(within(await line("A service is slow")).getByText(/2 steps cannot run/)).toBeTruthy();
    expect(within(await line("Snapshot a VM")).queryByText(/runbooks\/a\.md/)).toBeNull();
    expect(within(await line("Snapshot a VM")).getByText("never")).toBeTruthy();
  });

  it("shows a report as its first finding and when it was written (SC4)", async () => {
    mount("/agents#reports");
    const link = await screen.findByRole("link", { name: /Weekly digest/ });
    const row = link.closest("li") as HTMLElement;
    expect(within(row).getByText("Backup of vm-example-05 failed")).toBeTruthy();
    expect(within(row).queryByText(/Failed 2/)).toBeNull();
  });
});
