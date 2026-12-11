// Spec 042 T009: UI intents applied by the pages that declare them. Each page registers handlers,
// an intent applies only where a handler exists, and each has an undo and the page's own control.
import type { TimelineEventView } from "@infra-plane/contracts";
import { backupState } from "@infra-plane/ui/lib/fixtures";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineList } from "../app/components/timeline-list";
import { setAssistSelection } from "../app/lib/assist-selection";
import {
  applyUiIntent,
  resetUiIntents,
  undoUiIntent,
  useIntentOutcome,
  getUiIntentOutcome as useOutcome,
} from "../app/lib/ui-intents";
import Backups from "../app/routes/estate.reports.backups";
import { setupProfiles, sseAnswer, stubAssistFetch } from "./assist-profile-harness";
import { stubWidth } from "./assistant-harness";

vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  listTimeline: vi.fn(),
}));

const op = { kind: "operator" as const, subject: "ada", issuer: "https://idp.example.internal" };
const ev = (id: string, entity: string): TimelineEventView => ({
  id,
  at: "2026-12-09T11:50:00Z",
  kind: "plan.proposed",
  actor: op,
  via: null,
  summary: `Summary ${id}`,
  entity,
  outcome: null,
  link: `/plans/${id}`,
  source: "audit",
});

beforeEach(() => {
  stubWidth(1440);
  localStorage.clear();
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener() {}
      close() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetUiIntents();
  setAssistSelection(null);
});

const outcome = (key: string) => {
  function Show() {
    const o = useIntentOutcome(key);
    return <output data-testid="outcome">{o ? `${o.state}: ${o.text}` : "none"}</output>;
  }
  return Show;
};

function Loc() {
  return <output data-testid="loc">{useLocation().search}</output>;
}

function mountTimeline(
  url = "/timeline",
  props: Partial<React.ComponentProps<typeof TimelineList>> = {},
) {
  const Show = outcome("k");
  const router = createMemoryRouter(
    [
      {
        path: "/timeline",
        element: (
          <>
            <TimelineList
              initial={{
                events: [ev("a", "vm:101"), ev("b", "vm:102")],
                nextCursor: null,
                unreachable: [],
              }}
              {...props}
            />
            <Loc />
            <Show />
          </>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
}

describe("the registry", () => {
  it("applies an intent once, refuses one no page declares, and undoes", () => {
    mountTimeline();
    const part = {
      callId: "c1",
      intent: "filter",
      input: { field: "entity", value: "vm:101" },
    } as const;
    act(() => applyUiIntent("k", part));
    expect(screen.getByTestId("outcome").textContent).toBe(
      "applied: Filtered the Timeline to entity vm:101.",
    );
    act(() => applyUiIntent("k", { ...part, input: { field: "entity", value: "vm:999" } }));
    expect(screen.getByTestId("loc").textContent).toContain("entity=vm%3A101");
    act(() => applyUiIntent("k2", { callId: "c2", intent: "group", input: { by: "kind" } }));
    act(() => undoUiIntent("k"));
    expect(screen.getByTestId("outcome").textContent).toContain("undone");
    expect(screen.getByTestId("loc").textContent).toBe("");
  });
});

describe("Timeline", () => {
  it("filters by entity through the address and Clear is the page's own undo", async () => {
    mountTimeline();
    act(() =>
      applyUiIntent("k", {
        callId: "c",
        intent: "filter",
        input: { field: "entity", value: "vm:101" },
      }),
    );
    await waitFor(() => expect(screen.getByLabelText("Entity")).toHaveProperty("value", "vm:101"));
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByTestId("loc").textContent).toBe("");
  });

  it("refuses an entity or kind it does not know, writing nothing to the address", () => {
    mountTimeline();
    act(() =>
      applyUiIntent("k", {
        callId: "c",
        intent: "filter",
        input: { field: "entity", value: "not valid" },
      }),
    );
    expect(screen.getByTestId("outcome").textContent).toMatch(/^refused: Not applied/);
    expect(screen.getByTestId("loc").textContent).toBe("");
  });

  it("selects rows and clears the selection", async () => {
    mountTimeline();
    act(() => applyUiIntent("k", { callId: "c", intent: "select", input: { ids: ["b"] } }));
    expect(document.querySelectorAll("[data-slot=timeline-row][data-selected]")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(document.querySelectorAll("[data-selected]")).toHaveLength(0);
  });

  it("declares nothing where the list is fixed to one entity", () => {
    mountTimeline("/timeline", { entity: "vm:101" });
    act(() =>
      applyUiIntent("k", {
        callId: "c",
        intent: "filter",
        input: { field: "actor", value: "ada" },
      }),
    );
    expect(screen.getByTestId("outcome").textContent).toContain(
      "this page does not support filter",
    );
  });
});

describe("Backups report", () => {
  it("filters the subjects and offers Clear filter", async () => {
    const BackupsPage = Backups as unknown as (p: { loaderData: unknown }) => React.ReactNode;
    const Show = outcome("k");
    render(
      <MemoryRouter>
        <BackupsPage loaderData={backupState} />
        <Show />
      </MemoryRouter>,
    );
    const before = screen.getAllByRole("row").length - 1;
    act(() =>
      applyUiIntent("k", {
        callId: "c",
        intent: "filter",
        input: { field: "flagged", value: true },
      }),
    );
    const after = screen.getAllByRole("row").length - 1;
    expect(after).toBeLessThan(before);
    expect(document.querySelector("[data-slot=assist-line]")?.textContent).toContain("flagged");
    await userEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(screen.getAllByRole("row").length - 1).toBe(before);
    act(() =>
      applyUiIntent("k3", {
        callId: "c",
        intent: "filter",
        input: { field: "colour", value: "red" },
      }),
    );
    expect(useOutcome("k3")?.state).toBe("refused");
  });
});

describe("the conversation", () => {
  it("applies a streamed navigate, shows the action line with Undo, and Undo goes back", async () => {
    stubAssistFetch(() =>
      sseAnswer("Taking you there.", [
        ["ui-intent", { callId: "call-1", intent: "navigate", input: { to: "/estate" } }],
      ]),
    );
    const { router } = setupProfiles("/inbox");
    await userEvent.click(await screen.findByRole("button", { name: /^Assistant/ }));
    await userEvent.type(screen.getByLabelText("Ask the assistant"), "Go to Estate");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    const line = await waitFor(() => {
      const l = document.querySelector("[data-slot=view-action]") as HTMLElement;
      expect(l).not.toBeNull();
      return l;
    });
    expect(router.state.location.pathname).toBe("/estate");
    expect(line.textContent).toContain("Went to /estate.");
    await userEvent.click(within(line).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
    expect(document.querySelector("[data-slot=view-action]")?.textContent).toContain("Undone.");
    expect(within(line).queryByRole("button", { name: "Undo" })).toBeNull();
  });
});
