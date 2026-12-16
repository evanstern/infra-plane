// Spec 073 T010: the Drift report's "Last checked" and Infrastructure section, the config diff,
// the stack's config check and Reconcile switch, and the iac.drifted evidence body. The API is not
// contacted except through stubbed fetch; no value of a secret or an attribute appears anywhere.
import type {
  ConfigDrift,
  DriftCheckView,
  IacWorkspaceFinding,
  ReconcileView,
} from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StackConfigSection } from "../app/components/drift/stack-config-section";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import {
  configDetail,
  configOf,
  configPillState,
  reconcileSourceSentence,
  resourceLine,
  runHref,
  workspacePillState,
} from "../app/lib/drift-checks";
import DriftReportRoute from "../app/routes/estate.reports.drift";
import { driftReport, IMAGE_DRIFT } from "./drift-fixtures";
import { PLAN_ITEM } from "./inbox-fixture";
import { BASE, layoutData, renderAt } from "./stack-fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const KEY = `${IMAGE_DRIFT.host}/${IMAGE_DRIFT.stack}`;
const DIFF = "--- running\n+++ declared\n-image: web:1\n+image: web:2\n";

const config = (over: Partial<ConfigDrift> = {}): ConfigDrift => ({
  state: "drifted",
  reason: null,
  diff: DIFF,
  revision: "rev-1",
  ...over,
});
const workspace = (over: Partial<IacWorkspaceFinding> = {}): IacWorkspaceFinding => ({
  id: "compute",
  state: "drifted",
  errorWord: null,
  detailsUnavailable: false,
  resources: [
    { addr: "example_vm.web", action: "update", attributes: ["memory", "tags"], sensitive: false },
  ],
  ...over,
});
const check = (over: Partial<DriftCheckView> = {}): DriftCheckView => ({
  id: "drift-check:7",
  startedAt: "2026-12-12T10:00:00Z",
  finishedAt: "2026-12-12T10:00:05Z",
  outcome: "succeeded",
  scheduleRunId: "run-1",
  error: null,
  stacks: [
    {
      key: KEY,
      stack: IMAGE_DRIFT,
      config: config(),
      skipped: null,
    },
  ],
  workspaces: [workspace(), workspace({ id: "network", state: "in-sync", resources: [] })],
  reconcile: [],
  ...over,
});

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = DriftReportRoute as unknown as Loose;

function renderReport(loaderData: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "estate/reports/drift", element: <Page loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: ["/estate/reports/drift"] },
  );
  return render(<RouterProvider router={router} />);
}

const withChecks = (over: Record<string, unknown> = {}) => ({
  ...driftReport(),
  lastCheck: { id: "drift-check:7", finishedAt: "2026-12-12T10:00:05Z", outcome: "succeeded" },
  workspaces: check().workspaces,
  loadedCheck: { check: check(), scheduleId: "sched-1" },
  ...over,
});

describe("drift check helpers", () => {
  it("maps a config result to a Drift pill: only a check that ran is in sync or drifted", () => {
    expect(configPillState(config())).toBe("drifted");
    expect(configPillState(config({ state: "in-sync", diff: null }))).toBe("in-sync");
    expect(configPillState(config({ state: "not-checked", diff: null }))).toBe("unknown");
    expect(configPillState(config({ state: "failed", diff: null }))).toBe("unknown");
    expect(configDetail(config({ state: "not-checked" }))).toBe("not checked");
    expect(configDetail(config({ state: "failed" }))).toBe("check failed");
    expect(configDetail(config())).toBeUndefined();
  });

  it("maps a workspace, words a resource and finds a stack's config", () => {
    expect(workspacePillState(workspace())).toBe("drifted");
    expect(workspacePillState(workspace({ state: "failed" }))).toBe("unknown");
    expect(workspacePillState(workspace({ state: "in-sync" }))).toBe("in-sync");
    expect(resourceLine(workspace().resources[0] as never)).toBe(
      "example_vm.web: update (memory, tags)",
    );
    expect(resourceLine({ addr: "a.b", action: "delete", attributes: [], sensitive: false })).toBe(
      "a.b: delete",
    );
    expect(configOf(check(), KEY)?.state).toBe("drifted");
    expect(configOf(check(), "x/y")).toBeNull();
    expect(configOf(null, KEY)).toBeNull();
  });

  it("links a run to its schedule on Agents, or to the schedule list", () => {
    expect(runHref("s-1")).toBe("/agents#schedule-s-1");
    expect(runHref(null)).toBe("/agents#schedules-heading");
  });

  it("says where a reconcile value comes from", () => {
    const view = (over: Partial<ReconcileView>): ReconcileView => ({
      stack: KEY,
      setting: null,
      effective: false,
      source: "off",
      ...over,
    });
    expect(reconcileSourceSentence(view({}))).toMatch(/^Off\./);
    expect(reconcileSourceSentence(view({ source: "config", effective: true }))).toMatch(
      /by configuration/,
    );
    expect(reconcileSourceSentence(view({ source: "setting", effective: true }))).toMatch(
      /switched it on here/,
    );
    expect(reconcileSourceSentence(view({ source: "setting", effective: false }))).toMatch(
      /switched it off here/,
    );
  });
});

describe("Drift report with scheduled checks", () => {
  it("shows Last checked with a link to the run, the Config column and the Infrastructure section", async () => {
    renderReport(withChecks());
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    const last = document.querySelector('[data-slot="last-checked"]') as HTMLElement;
    expect(last.textContent).toContain("Last checked");
    expect(within(last).getByRole("link", { name: "Open the run" }).getAttribute("href")).toBe(
      "/agents#schedule-sched-1",
    );
    const table = screen.getByRole("table", { name: "Stacks" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Stack", "Declared", "Running", "Config"]);
    const row = within(table).getByRole("row", { name: /demo-shop/ });
    expect(row.querySelectorAll('[data-state="drifted"]').length).toBeGreaterThan(0);

    // The row expands to the config diff next to the findings.
    await userEvent
      .setup()
      .click(within(table).getByRole("button", { name: "Show findings for demo-shop" }));
    const diff = screen.getByRole("group", { name: "Config check for demo-shop" });
    expect(diff.textContent).toContain("+image: web:2");

    const infra = screen.getByRole("region", { name: "Infrastructure" });
    expect(infra.id).toBe("infrastructure");
    const rows = within(infra).getByRole("table", { name: "Workspaces" });
    expect(within(rows).getByRole("row", { name: /compute/ }).textContent).toContain(
      "example_vm.web: update (memory, tags)",
    );
    expect(
      within(rows)
        .getByRole("row", { name: /network/ })
        .querySelector('[data-state="in-sync"]'),
    ).toBeTruthy();
  });

  it("says a failed check failed and that the findings are from an earlier one", async () => {
    renderReport(
      withChecks({
        lastCheck: { id: "drift-check:8", finishedAt: "2026-12-12T11:00:00Z", outcome: "failed" },
        loadedCheck: {
          check: check({ outcome: "failed", error: "every IaC workspace failed" }),
          scheduleId: null,
        },
      }),
    );
    const last = (await screen.findByText(/The check failed/)).closest("p") as HTMLElement;
    expect(last.textContent).toContain("every IaC workspace failed");
    expect(within(last).getByRole("link").getAttribute("href")).toBe("/agents#schedules-heading");
  });

  it("names the schedule to add before the first run, and the config key when no workspace is configured", async () => {
    renderReport({ ...driftReport(), lastCheck: null, workspaces: [] });
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    expect(document.querySelector('[data-slot="last-checked"]')?.textContent).toContain(
      "Drift check",
    );
    expect(screen.getByRole("region", { name: "Infrastructure" }).textContent).toContain(
      "IP_IAC_FILE",
    );
    // No Config column without a check.
    expect(screen.queryByRole("columnheader", { name: "Config" })).toBeNull();
  });

  it("leaves the check parts out where drift checks are not configured", async () => {
    renderReport(driftReport());
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    expect(document.querySelector('[data-slot="last-checked"]')).toBeNull();
    expect(screen.queryByRole("region", { name: "Infrastructure" })).toBeNull();
  });

  it("a failed workspace shows its error word and a not-checked stack no diff", async () => {
    renderReport(
      withChecks({
        workspaces: [workspace({ state: "failed", errorWord: "not-installed", resources: [] })],
        loadedCheck: {
          check: check({
            stacks: [
              {
                key: KEY,
                stack: IMAGE_DRIFT,
                config: config({
                  state: "not-checked",
                  reason: "the deploy runner has no check mode",
                  diff: null,
                }),
                skipped: null,
              },
            ],
          }),
          scheduleId: null,
        },
      }),
    );
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    expect(screen.getByRole("region", { name: "Infrastructure" }).textContent).toContain(
      "not-installed",
    );
    // Not checked is not drift: the row expands for its findings only.
    const table = screen.getByRole("table", { name: "Stacks" });
    await userEvent
      .setup()
      .click(within(table).getByRole("button", { name: "Show findings for demo-shop" }));
    expect(screen.queryByRole("group", { name: /Config check/ })).toBeNull();
  });
});

describe("stack Changes tab config check", () => {
  it("shows the latest config diff, or why the stack was not checked", () => {
    const { rerender } = render(
      <StackConfigSection
        check={{ checkId: "drift-check:7", finishedAt: "2026-12-12T10:00:05Z", config: config() }}
      />,
    );
    const section = screen.getByRole("region", { name: "Config check" });
    expect(
      within(section).getByRole("group", { name: "Latest config diff" }).textContent,
    ).toContain("+image: web:2");
    rerender(
      <StackConfigSection
        check={{
          checkId: "drift-check:7",
          finishedAt: "2026-12-12T10:00:05Z",
          config: config({
            state: "not-checked",
            reason: "the stack was never deployed from here",
            diff: null,
          }),
        }}
      />,
    );
    expect(screen.getByRole("region", { name: "Config check" }).textContent).toContain(
      "never deployed from here",
    );
  });
});

describe("Reconcile switch on the stack page", () => {
  const view = (over: Partial<ReconcileView> = {}): ReconcileView => ({
    stack: "docker-example-01/demo-shop",
    setting: null,
    effective: false,
    source: "off",
    ...over,
  });
  const withReconcile = (reconcile: ReconcileView | null) => ({ ...layoutData(), reconcile });

  it("is absent where drift checks are not configured", async () => {
    renderAt(BASE, withReconcile(null) as never);
    await screen.findByRole("list", { name: "Containers" });
    expect(screen.queryByRole("switch", { name: "Reconcile" })).toBeNull();
  });

  it("is one line that says whether it is on, and opens to the switch", async () => {
    renderAt(BASE, withReconcile(view({ source: "config", effective: true })) as never);
    const line = await screen.findByText(/^Reconcile is on/);
    const details = line.closest("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector('input[role="switch"]')).toBeTruthy();
    cleanup();
    renderAt(BASE, withReconcile(view()) as never);
    expect(await screen.findByText("Reconcile is off")).toBeTruthy();
  });

  it("says where the effective value comes from", async () => {
    renderAt(BASE, withReconcile(view({ source: "config", effective: true })) as never);
    const sw = (await screen.findByRole("switch", { name: "Reconcile" })) as HTMLInputElement;
    expect(sw.checked).toBe(true);
    expect(
      document.querySelector('[data-slot="reconcile-source"]')?.getAttribute("data-source"),
    ).toBe("config");
  });

  it("switching it on records the setting with the CSRF token and shows it wins over config", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json(
        view({
          effective: true,
          source: "setting",
          setting: {
            stack: "docker-example-01/demo-shop",
            enabled: true,
            setBy: "operator:example",
            setAt: "2026-12-12T10:00:00Z",
          },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderAt(BASE, withReconcile(view()) as never);
    const sw = (await screen.findByRole("switch", { name: "Reconcile" })) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    await userEvent.setup().click(sw);
    await waitFor(() => expect(sw.checked).toBe(true));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/stacks/docker-example-01/demo-shop/reconcile");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({ enabled: true });
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("tok-1");
    expect(
      document.querySelector('[data-slot="reconcile-source"]')?.getAttribute("data-source"),
    ).toBe("setting");
  });

  it("shows a refusal and leaves the switch where it was", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "not-operator", message: "Only an operator may do this." } },
          { status: 403 },
        ),
      ),
    );
    renderAt(BASE, withReconcile(view()) as never);
    const sw = (await screen.findByRole("switch", { name: "Reconcile" })) as HTMLInputElement;
    await userEvent.setup().click(sw);
    await screen.findByText(/Only an operator may do this/);
    expect(sw.checked).toBe(false);
  });
});

describe("iac.drifted evidence body", () => {
  const item = { ...PLAN_ITEM, id: "iac.drifted:compute", kind: "iac.drifted" };
  const stub = (checks: unknown[], full: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/drift-checks?") ? Response.json({ checks }) : Response.json(full),
      ),
    );
  const summary = {
    id: "drift-check:7",
    startedAt: "2026-12-12T10:00:00Z",
    finishedAt: "2026-12-12T10:00:05Z",
    outcome: "succeeded",
    stacksChecked: 1,
    stacksDrifted: 0,
    configDrifted: 0,
    workspacesDrifted: 1,
    workspacesFailed: 0,
    plansProposed: 0,
  };
  beforeEach(() => undefined);

  it("is registered for iac.drifted", () => {
    expect(evidenceBodyFor("iac.drifted")).not.toBeNull();
  });

  it("lists the resources and attribute names that differ", async () => {
    stub([summary], check());
    const Body = evidenceBodyFor("iac.drifted");
    if (!Body) throw new Error("no body");
    render(<Body item={item} />);
    const list = await screen.findByRole("list", { name: "Resources of compute" });
    expect(list.textContent).toContain("example_vm.web: update (memory, tags)");
  });

  it("says so when the latest check no longer finds drift, or has none", async () => {
    stub([summary], check({ workspaces: [workspace({ state: "in-sync", resources: [] })] }));
    const Body = evidenceBodyFor("iac.drifted");
    if (!Body) throw new Error("no body");
    const { unmount } = render(<Body item={item} />);
    await screen.findByText(/no longer finds drift/);
    unmount();
    stub([], null);
    render(<Body item={item} />);
    await screen.findByText(/no longer finds drift/);
  });

  it("says the read failed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    const Body = evidenceBodyFor("iac.drifted");
    if (!Body) throw new Error("no body");
    render(<Body item={item} />);
    await screen.findByText(/could not be read/);
  });
});

describe("drift.detected evidence body with config evidence", () => {
  it("adds the config diff when the item rests on config evidence", async () => {
    const item = {
      ...PLAN_ITEM,
      id: `drift.detected:${KEY}`,
      kind: "drift.detected",
      evidence: [{ ...PLAN_ITEM.evidence[0], kind: "config" }],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/drift-checks?")) {
          return Response.json({
            checks: [
              {
                id: "drift-check:7",
                startedAt: "2026-12-12T10:00:00Z",
                finishedAt: "2026-12-12T10:00:05Z",
                outcome: "succeeded",
                stacksChecked: 1,
                stacksDrifted: 0,
                configDrifted: 1,
                workspacesDrifted: 0,
                workspacesFailed: 0,
                plansProposed: 0,
              },
            ],
          });
        }
        if (url.startsWith("/api/drift-checks/")) return Response.json(check());
        return Response.json(IMAGE_DRIFT);
      }),
    );
    const Body = evidenceBodyFor("drift.detected");
    if (!Body) throw new Error("no body");
    render(<Body item={item as never} />);
    const diff = await screen.findByRole("group", { name: "Config check" });
    expect(diff.textContent).toContain("+image: web:2");
  });
});
