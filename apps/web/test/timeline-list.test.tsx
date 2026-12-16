// Spec 043 phase 4: the timeline list. api is mocked; the address carries the filters.
import type { TimelineEventView, TimelinePage } from "@infra-plane/contracts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_DEBOUNCE_MS, TimelineList } from "../app/components/timeline-list";

const listTimeline = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  listTimeline: (...args: unknown[]) => listTimeline(...args),
}));

const op = { kind: "operator" as const, subject: "ada", issuer: "https://idp.example.internal" };
const ev = (id: string, over: Partial<TimelineEventView> = {}): TimelineEventView => ({
  id,
  at: "2026-12-09T11:50:00Z",
  kind: "plan.proposed",
  actor: op,
  via: null,
  summary: `Summary ${id}`,
  entity: "vm:101",
  outcome: null,
  link: `/plans/${id}`,
  source: "audit",
  ...over,
});
const page = (events: TimelineEventView[], over: Partial<TimelinePage> = {}): TimelinePage => ({
  events,
  nextCursor: null,
  unreachable: [],
  ...over,
});

function Probe() {
  const l = useLocation();
  return <output data-testid="loc">{l.search}</output>;
}

function mount(props: Partial<React.ComponentProps<typeof TimelineList>> & { url?: string } = {}) {
  const { url = "/timeline", ...rest } = props;
  const router = createMemoryRouter(
    [
      {
        path: "/timeline",
        element: (
          <>
            <TimelineList initial={page([ev("a"), ev("b")])} {...rest} />
            <Probe />
          </>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => listTimeline.mockReset());

describe("TimelineList", () => {
  it("renders the rows", () => {
    mount();
    expect(screen.getByText("Summary a")).toBeTruthy();
    expect(screen.getByText("Summary b")).toBeTruthy();
  });

  it("draws a pull request opened by an agent, with its actor and an external link (spec 117 D11)", () => {
    mount({
      initial: page([
        ev("pr", {
          kind: "fix-pr.opened",
          actor: { kind: "agent", keyId: "key-example-01" },
          summary: "Pull request opened in demo/infra: Pin the relay image",
          entity: null,
          link: "https://forge.example.internal/demo/infra/pull/7",
        }),
      ]),
    });
    const row = document.querySelector("[data-kind='fix-pr.opened']");
    expect(row?.textContent).toContain("Pull request opened");
    expect(row?.textContent).toContain("Pin the relay image");
    expect(
      screen
        .getByRole("link", { name: /Open: Pull request opened in demo\/infra/ })
        .getAttribute("href"),
    ).toBe("https://forge.example.internal/demo/infra/pull/7");
  });

  it("draws the events of an incident as one group row with a link to the incident", () => {
    const incident = { id: "inc-1", title: "demo-web is down", link: "/incidents/inc-1" };
    mount({
      initial: page([
        ev("a"),
        ev("b", { incident, kind: "incident", link: "/incidents/inc-1" }),
        ev("c", { incident, kind: "alert.fired" }),
      ]),
    });
    const group = screen.getByRole("link", { name: "demo-web is down" });
    expect(group.getAttribute("href")).toBe("/incidents/inc-1");
    const nested = screen.getByRole("list", { name: "Events of demo-web is down" });
    expect(within(nested).getByText("Summary b")).toBeTruthy();
    expect(within(nested).getByText("Summary c")).toBeTruthy();
    expect(screen.getByText("2 events")).toBeTruthy();
    expect(within(nested).queryByText("Summary a")).toBeNull();
  });

  it("draws a plan as one row that opens in place, and asks the server to group plans (spec 145)", async () => {
    const user = userEvent.setup();
    mount({
      initial: page(
        [
          ev("a", {
            kind: "change.applied",
            summary: "Restore drill of demo-web — applied, succeeded",
            plan: {
              id: "p9",
              title: "Restore drill of demo-web",
              events: [
                ev("a0", { summary: "Proposed restore drill" }),
                ev("a", { kind: "change.applied", summary: "Applied restore drill: ok" }),
              ],
            },
          }),
        ],
        { nextCursor: "next" },
      ),
    });
    expect(screen.queryByText("Proposed restore drill")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Restore drill of demo-web — applied/ }));
    expect(screen.getByText("Proposed restore drill")).toBeTruthy();
    listTimeline.mockResolvedValue(page([]));
    await user.click(screen.getByRole("button", { name: "Load older" }));
    expect(listTimeline).toHaveBeenCalledWith(
      expect.objectContaining({ group: "plan", cursor: "next" }),
    );
  });

  it("does not group plans on an entity's Changes tab", async () => {
    const user = userEvent.setup();
    mount({ entity: "vm:101", initial: page([ev("a")], { nextCursor: "next" }) });
    listTimeline.mockResolvedValue(page([]));
    await user.click(screen.getByRole("button", { name: "Load older" }));
    expect(listTimeline.mock.calls[0]?.[0]).not.toHaveProperty("group");
  });

  it("offers the incident kind as a filter", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("checkbox", { name: "Incident" }));
    expect(new URLSearchParams(screen.getByTestId("loc").textContent ?? "").getAll("kind")).toEqual(
      ["incident"],
    );
  });

  it("reads filters from the address", () => {
    mount({ url: "/timeline?window=24h&entity=vm:101&kind=backup.run&actor=ada" });
    expect((screen.getByLabelText("Time window") as HTMLSelectElement).value).toBe("24h");
    expect((screen.getByLabelText("Entity") as HTMLInputElement).value).toBe("vm:101");
    expect((screen.getByLabelText("Actor") as HTMLInputElement).value).toBe("ada");
    expect((screen.getByRole("checkbox", { name: "Backup run" }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect(
      (screen.getByRole("checkbox", { name: "Plan proposed" }) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it("writes filter changes to the address", async () => {
    const user = userEvent.setup();
    mount();
    await user.selectOptions(screen.getByLabelText("Time window"), "1h");
    expect(screen.getByTestId("loc").textContent).toContain("window=1h");
    await user.click(screen.getByRole("checkbox", { name: "Backup run" }));
    await user.click(screen.getByRole("checkbox", { name: "Change applied" }));
    const q = new URLSearchParams(screen.getByTestId("loc").textContent ?? "");
    expect(q.getAll("kind")).toEqual(["backup.run", "change.applied"]);
    await user.type(screen.getByLabelText("Actor"), "ada");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByTestId("loc").textContent).toContain("actor=ada");
  });

  it("offers Clear only when a filter is set, and Clear empties the address", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<span />);
    unmount();
    mount({ url: "/timeline?kind=backup.run&actor=ada" });
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByTestId("loc").textContent).toBe("");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("shows no Clear with the default view", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("hides the entity filter when the entity is fixed", () => {
    mount({ entity: "vm:101" });
    expect(screen.queryByLabelText("Entity")).toBeNull();
  });

  it("loads older events with the cursor and appends them", async () => {
    const user = userEvent.setup();
    listTimeline.mockResolvedValue(page([ev("c")]));
    mount({ initial: page([ev("a")], { nextCursor: "cur1" }), url: "/timeline?actor=ada" });
    await user.click(screen.getByRole("button", { name: "Load older" }));
    await waitFor(() => expect(screen.getByText("Summary c")).toBeTruthy());
    expect(screen.getByText("Summary a")).toBeTruthy();
    expect(listTimeline.mock.calls[0]?.[0]).toMatchObject({ cursor: "cur1", actor: "ada" });
    expect(screen.queryByRole("button", { name: "Load older" })).toBeNull();
  });

  it("names unreachable sources", () => {
    mount({ initial: page([ev("a")], { unreachable: ["backups"] }) });
    expect(screen.getByRole("alert").textContent).toContain("backups");
  });

  it("shows an empty state with a wider-window action", async () => {
    const user = userEvent.setup();
    mount({ initial: page([]), url: "/timeline?window=1h" });
    expect(screen.getByText("No changes in this window.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show all time" }));
    expect(screen.getByTestId("loc").textContent).toContain("window=all");
  });

  it("names the bad filter from a 400 error", () => {
    mount({ initial: null, error: "Request failed (400): kind: unknown kind 'x'" });
    expect(screen.getByRole("alert").textContent).toContain("kind: unknown kind 'x'");
  });

  describe("search (spec 099 D6)", () => {
    it("reads q from the address into the search field", () => {
      mount({ url: "/timeline?q=pre-upgrade" });
      expect((screen.getByLabelText("Search") as HTMLInputElement).value).toBe("pre-upgrade");
      expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
    });

    it("writes q to the address after the debounce, not before", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-12T10:00:00Z"), shouldAdvanceTime: false });
      try {
        mount();
        fireEvent.change(screen.getByLabelText("Search"), { target: { value: "pre-upgrade" } });
        act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 50));
        expect(screen.getByTestId("loc").textContent).toBe("");
        act(() => vi.advanceTimersByTime(100));
        expect(new URLSearchParams(screen.getByTestId("loc").textContent ?? "").get("q")).toBe(
          "pre-upgrade",
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("searches at once on Enter", async () => {
      const user = userEvent.setup();
      mount();
      await user.type(screen.getByLabelText("Search"), "snap{Enter}");
      expect(screen.getByTestId("loc").textContent).toContain("q=snap");
    });

    it("says how far back the search looked and offers Search further", async () => {
      const user = userEvent.setup();
      listTimeline.mockResolvedValue(
        page([ev("c")], { nextCursor: null, searchedTo: "2026-11-01T08:30:00Z" }),
      );
      mount({
        initial: page([], { nextCursor: "cur1", searchedTo: "2026-12-01T08:30:00Z" }),
        url: "/timeline?q=pre-upgrade",
      });
      expect(screen.getByText(/Searched back to/).textContent).toContain("2026");
      expect(screen.queryByRole("button", { name: "Load older" })).toBeNull();
      await user.click(screen.getByRole("button", { name: "Search further" }));
      await waitFor(() => expect(screen.getByText("Summary c")).toBeTruthy());
      expect(listTimeline.mock.calls[0]?.[0]).toMatchObject({ q: "pre-upgrade", cursor: "cur1" });
      expect(screen.queryByText(/Searched back to/)).toBeNull();
    });

    it("names the search in the empty state", () => {
      mount({ initial: page([]), url: "/timeline?q=nothing" });
      expect(screen.getByText('No changes match "nothing" in this window.')).toBeTruthy();
    });
  });
});
