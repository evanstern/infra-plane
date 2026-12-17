import type { TimelineEventView } from "@infra-plane/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import {
  groupTimelineEvents,
  TimelineIncidentGroup,
  TimelineRow,
} from "../src/components/ds/timeline-row";

const base: TimelineEventView = {
  id: "e1",
  at: "2026-12-09T11:50:00Z",
  kind: "plan.proposed",
  actor: { kind: "operator", subject: "ada", issuer: "https://idp.example.internal" },
  via: null,
  summary: "Proposed reboot of vm:101",
  entity: "vm:101",
  outcome: "ok",
  link: "/plans/p1",
  source: "audit",
};

function row(over: Partial<TimelineEventView> = {}, showEntity = true) {
  return render(
    <MemoryRouter>
      <ol>
        <TimelineRow event={{ ...base, ...over }} showEntity={showEntity} />
      </ol>
    </MemoryRouter>,
  );
}

describe("TimelineRow", () => {
  it("carries the event id as a stable data-event-id", () => {
    const { container } = row({ id: "evt-42" });
    expect(container.querySelector("[data-slot=timeline-row]")?.getAttribute("data-event-id")).toBe(
      "evt-42",
    );
  });

  it("renders the time as a fixed-width YYYY-MM-DD HH:mm whatever the date", () => {
    const text = (at: string) => {
      const { container, unmount } = row({ at });
      const out = container.querySelector("time")?.textContent ?? "";
      unmount();
      return out;
    };
    const a = text("2026-12-09T20:43:19Z");
    const b = text("2026-01-11T05:03:19Z");
    expect(a).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(b).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(a).toHaveLength(b.length);
  });

  it("shows time, actor, kind, summary, entity link and record link", () => {
    const { container } = row();
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe(base.at);
    expect(container.querySelector("time")?.className).toContain("tabular-nums");
    expect(container.querySelector("time")?.getAttribute("title")).toBe(base.at);
    expect(container.querySelector("[data-kind=operator]")).not.toBeNull();
    expect(screen.getByText("Plan proposed")).toBeTruthy();
    expect(screen.getByText("Proposed reboot of vm:101")).toBeTruthy();
    expect(screen.getByRole("link", { name: "vm:101" }).getAttribute("href")).toBe(
      "/estate/vms/101",
    );
    expect(screen.getByRole("link", { name: /Open: Proposed reboot/ }).getAttribute("href")).toBe(
      "/plans/p1",
    );
    expect(container.querySelector("[data-slot=status-badge]")).toBeNull();
    expect(screen.queryByText("via assistant")).toBeNull();
  });

  it("says via assistant when the assistant acted", () => {
    row({ via: "assistant" });
    expect(screen.getByText("via assistant")).toBeTruthy();
  });

  it("links a node entity to its estate page", () => {
    row({ entity: "node:pve-example-01", link: null });
    expect(screen.getByRole("link", { name: "node:pve-example-01" }).getAttribute("href")).toBe(
      "/estate/nodes/pve-example-01",
    );
    expect(screen.queryByRole("link", { name: /Open:/ })).toBeNull();
  });

  it("links a share entity to its estate page", () => {
    row({ entity: "share:nas-a/media", link: null });
    expect(screen.getByRole("link", { name: "share:nas-a/media" }).getAttribute("href")).toBe(
      "/estate/shares/nas-a/media",
    );
  });

  it("does not link an entity that has no page", () => {
    row({ entity: "service:db", link: null });
    expect(screen.getByText("service:db").closest("a")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("hides the entity when the list is fixed to one", () => {
    row({}, false);
    expect(screen.queryByText("vm:101")).toBeNull();
  });

  it.each([
    ["failed", "failed"],
    ["unknown", "unknown"],
    ["running", "running"],
  ] as const)("shows a %s outcome with a state pill", (outcome, state) => {
    const { container } = row({ outcome });
    expect(container.querySelector(`[data-slot=status-badge][data-state=${state}]`)).not.toBeNull();
  });
});

describe("incident groups (spec 066 D8)", () => {
  const incident = { id: "inc-1", title: "demo-web is down", link: "/incidents/inc-1" };
  const ev = (id: string, over: Partial<TimelineEventView> = {}): TimelineEventView => ({
    ...base,
    id,
    summary: `Summary ${id}`,
    ...over,
  });

  it("groups the events of one incident where its newest event sits and keeps the others single", () => {
    const entries = groupTimelineEvents([
      ev("a"),
      ev("b", { incident }),
      ev("c"),
      ev("d", { incident }),
    ]);
    expect(entries.map((e) => e.kind)).toEqual(["event", "incident", "event"]);
    const group = entries[1];
    expect(group?.kind === "incident" && group.events.map((e) => e.id)).toEqual(["b", "d"]);
  });

  it("draws the group header with a link to the incident and its events nested", () => {
    const { container } = render(
      <MemoryRouter>
        <ol>
          <TimelineIncidentGroup incident={incident} events={[ev("b", { incident })]} />
        </ol>
      </MemoryRouter>,
    );
    const li = container.querySelector("[data-slot=timeline-incident-group]");
    expect(li?.getAttribute("data-incident-id")).toBe("inc-1");
    expect(screen.getByRole("link", { name: "demo-web is down" }).getAttribute("href")).toBe(
      "/incidents/inc-1",
    );
    expect(screen.getByText("1 event")).toBeTruthy();
    expect(li?.querySelector("[data-slot=timeline-row]")?.getAttribute("data-event-id")).toBe("b");
  });
});

describe("TimelineRow for a plan (spec 145)", () => {
  const planRow: TimelineEventView = {
    ...base,
    id: "e3",
    kind: "change.applied",
    summary: "Restore drill of demo-web — applied, succeeded",
    plan: {
      id: "p1",
      title: "Restore drill of demo-web",
      events: [
        { ...base, id: "e1", at: "2026-12-09T11:40:00Z", summary: "Proposed restore drill" },
        {
          ...base,
          id: "e2",
          at: "2026-12-09T11:45:00Z",
          kind: "plan.approved",
          summary: "Approved restore drill",
        },
        {
          ...base,
          id: "e3",
          at: "2026-12-09T11:50:00Z",
          kind: "change.applied",
          summary: "Applied restore drill: ok",
        },
      ],
    },
  };

  it("says where the plan ended and opens in place to its events, oldest first", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ol>
          <TimelineRow event={planRow} />
        </ol>
      </MemoryRouter>,
    );
    const toggle = screen.getByRole("button", {
      name: /Restore drill of demo-web — applied, succeeded/,
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Proposed restore drill")).toBeNull();
    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.getAttribute("data-slot") === "timeline-plan-event");
    expect(items.map((li) => li.getAttribute("data-kind"))).toEqual([
      "plan.proposed",
      "plan.approved",
      "change.applied",
    ]);
    expect(screen.getByRole("link", { name: /Open the plan/ }).getAttribute("href")).toBe(
      "/plans/p1",
    );
  });

  it("a row with no plan has nothing to open", () => {
    row();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
