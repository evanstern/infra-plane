// TASK-194 (spec 165): the incident page as a brief, the fixing plan's block, four tabs, and notes
// as entries of What happened. The api module's incident and plan calls are mocked.
import type { PlanDetailView } from "@infra-plane/contracts";
import { chatDrillBrief, planReboot } from "@infra-plane/ui/lib/fixtures";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IncidentPage } from "../app/components/incidents/incident-view";
import { INCIDENT_ID, incidentFixture, OPERATOR } from "./incident-fixtures";

const fns = {
  getIncident: vi.fn(),
  addIncidentNote: vi.fn(),
  getPostmortem: vi.fn(),
  getPlan: vi.fn(),
  decidePlan: vi.fn(),
  applyPlan: vi.fn(),
};
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getIncident: (...a: unknown[]) => fns.getIncident(...a),
  addIncidentNote: (...a: unknown[]) => fns.addIncidentNote(...a),
  getPostmortem: (...a: unknown[]) => fns.getPostmortem(...a),
  getPlan: (...a: unknown[]) => fns.getPlan(...a),
  decidePlan: (...a: unknown[]) => fns.decidePlan(...a),
  applyPlan: (...a: unknown[]) => fns.applyPlan(...a),
}));

const NOW = Date.parse("2026-12-12T08:30:00.000Z");
const plan = (id: string, over: Partial<PlanDetailView> = {}): PlanDetailView =>
  ({
    ...planReboot,
    id,
    status: "pending",
    version: 2,
    expiresAt: "2099-01-01T00:00:00Z",
    brief: { ...chatDrillBrief, title: `Title of ${id}` },
    ...over,
  }) as PlanDetailView;

const link = (planId: string, linkedAt: string) => ({ planId, linkedAt, by: OPERATOR });

function mount(incident = incidentFixture()) {
  const router = createMemoryRouter(
    [
      {
        path: "/incidents/:id",
        element: (
          <IncidentPage initial={incident} initialPostmortem={null} csrf="tok-1" nowMs={NOW} />
        ),
      },
    ],
    { initialEntries: [`/incidents/${INCIDENT_ID}`] },
  );
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
  fns.getPostmortem.mockResolvedValue(null);
  fns.getPlan.mockRejectedValue(new Error("not read"));
  window.history.replaceState(null, "", "/");
});
afterEach(cleanup);

describe("the brief and the tabs", () => {
  it("shows the title, state, sentence, three facts and the buttons", () => {
    mount(
      incidentFixture({
        entities: ["vm:101", "vm:102", "vm:103", "vm:104"],
      }),
    );
    expect(screen.getByRole("heading", { level: 1, name: "demo-web is down" })).toBeTruthy();
    expect(
      screen.getByText("Declared 30m ago by demo-operator; nobody has picked it up."),
    ).toBeTruthy();
    const brief = screen
      .getByRole("article")
      .querySelector<HTMLElement>("[data-slot=incident-brief]") as HTMLElement;
    expect(within(brief).getByText("Touches")).toBeTruthy();
    expect(within(brief).getByText("and 1 more")).toBeTruthy();
    expect(within(brief).getByText("Since")).toBeTruthy();
    expect(within(brief).getByText("Now")).toBeTruthy();
    expect(within(brief).getByText(/HttpDown/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Acknowledge" })).toBeTruthy();
  });

  it("says when there is no reading yet", () => {
    mount(incidentFixture({ evidence: [] }));
    expect(screen.getByText("No reading yet.")).toBeTruthy();
  });

  it("opens on What happened with four tabs; #plans opens Plans", () => {
    mount();
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["What happened", "Evidence", "Plans", "Postmortem"]);
    expect(screen.getByRole("tab", { name: "What happened" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    cleanup();
    window.history.replaceState(null, "", "/#plans");
    mount();
    expect(screen.getByRole("tab", { name: "Plans" }).getAttribute("aria-selected")).toBe("true");
  });

  it("says the postmortem comes once resolved, before resolve", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("tab", { name: "Postmortem" }));
    expect(screen.getByText("Write the postmortem once the incident is resolved.")).toBeTruthy();
  });
});

describe("notes as entries of What happened", () => {
  it("shows a note once, in time order, with no Notes section", () => {
    const base = incidentFixture();
    const event = (id: string, at: string, summary: string) => ({
      ...(base.events[0] as (typeof base.events)[number]),
      id,
      at,
      summary,
    });
    mount(
      incidentFixture({
        noteCount: 1,
        notes: [
          { id: "n1", at: "2026-12-12T08:10:00.000Z", by: OPERATOR, text: "Restarted nginx" },
        ],
        events: [
          event(
            "incident:e2",
            "2026-12-12T08:10:00.000Z",
            "Incident demo-web is down: Restarted nginx",
          ),
          event("incident:e1", "2026-12-12T08:00:00.000Z", "Incident declared: demo-web is down"),
        ],
      }),
    );
    const timeline = screen.getByRole("region", { name: "Incident timeline" });
    expect(within(timeline).getAllByText(/Restarted nginx/)).toHaveLength(1);
    const rows = Array.from(timeline.querySelectorAll("[data-slot=timeline-row]"));
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Incident declared"),
      expect.stringContaining("Note: Restarted nginx"),
    ]);
    expect(screen.queryByRole("heading", { name: "Notes" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Notes" })).toBeNull();
  });
});

describe("the plan that would fix it", () => {
  const acked = (plans: ReturnType<typeof link>[]) =>
    incidentFixture({
      status: "acknowledged",
      acknowledgedAt: "2026-12-12T08:20:00.000Z",
      acknowledgedBy: OPERATOR,
      plans,
    });

  it("approves and runs a non-destructive plan from its block", async () => {
    const user = userEvent.setup();
    fns.getPlan.mockResolvedValue(plan("p1"));
    fns.decidePlan.mockResolvedValue({});
    fns.applyPlan.mockResolvedValue({});
    mount(acked([link("p1", "2026-12-12T08:15:00.000Z")]));
    const block = await screen.findByRole("region", { name: "The plan that would fix it" });
    expect(await within(block).findByText(chatDrillBrief.sentence)).toBeTruthy();
    expect(screen.getByText(/A plan to fix it waits for you\./)).toBeTruthy();
    await user.click(within(block).getByRole("button", { name: /Approve and run/ }));
    await waitFor(() => expect(fns.decidePlan).toHaveBeenCalledWith("p1", "approve", 2, "tok-1"));
    await waitFor(() => expect(fns.applyPlan).toHaveBeenCalledWith("p1", "tok-1"));
  });

  it("gives a destructive plan no approve or run control, and links to its page", async () => {
    fns.getPlan.mockResolvedValue(plan("p2", { destructive: true }));
    mount(acked([link("p2", "2026-12-12T08:15:00.000Z")]));
    const block = await screen.findByRole("region", { name: "The plan that would fix it" });
    const open = await within(block).findByRole("link", { name: /Open the plan page/ });
    expect(open.getAttribute("href")).toBe("/plans/p2");
    expect(within(block).queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(within(block).queryByRole("button", { name: /Run/ })).toBeNull();
  });

  it("shows nothing for a plan that no longer waits", async () => {
    fns.getPlan.mockResolvedValue(plan("p3", { status: "applied" }));
    mount(acked([link("p3", "2026-12-12T08:15:00.000Z")]));
    await waitFor(() => expect(fns.getPlan).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "The plan that would fix it" })).toBeNull();
  });

  it("shows the newest of several waiting plans and a line that opens Plans", async () => {
    const user = userEvent.setup();
    fns.getPlan.mockImplementation(async (id: string) => plan(id));
    mount(
      acked([
        link("old", "2026-12-12T08:10:00.000Z"),
        link("new", "2026-12-12T08:15:00.000Z"),
        link("mid", "2026-12-12T08:12:00.000Z"),
      ]),
    );
    const block = await screen.findByRole("region", { name: "The plan that would fix it" });
    expect(within(block).getByText(/2 more plans wait/)).toBeTruthy();
    expect(block.querySelector("[data-slot=incident-plan-block]")).not.toBeNull();
    await user.click(within(block).getByRole("button", { name: "see Plans" }));
    expect(screen.getByRole("tab", { name: /Plans/ }).getAttribute("aria-selected")).toBe("true");
    const rows = within(screen.getByRole("list", { name: "Plans" })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0] as HTMLElement).getByRole("link", { name: "Title of old" })).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("Waits for approval")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Plans/ }).textContent).toContain("3");
  });
});
