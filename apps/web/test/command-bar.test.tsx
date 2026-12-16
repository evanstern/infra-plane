// Spec 035, T003: the command bar. Opens with Ctrl or Cmd+K and closes with Escape, returning
// focus; the combobox moves with the keys; the scope chip names the entity; Run navigates with
// ?run= and never writes; Ask hands the text to the assistant; the VM page shows the prompt.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantProvider, useAssistant } from "../app/components/assistant/assistant-provider";
import { CommandBar } from "../app/components/command-bar/command-bar";
import type { TreeNode } from "../app/lib/tree";
import VmOverview from "../app/routes/estate.vms.$vmid._index";

vi.mock("../app/lib/shell-data", () => {
  const vm = (id: number, name: string): TreeNode => ({
    id: `vm:${id}`,
    kind: "vm",
    name,
    to: `/estate/vms/${id}`,
    flag: null,
    children: [],
  });
  const tree: TreeNode = {
    id: "realm",
    kind: "realm",
    name: "Estate",
    to: "/estate",
    flag: null,
    children: [
      {
        id: "node:node-a",
        kind: "node",
        name: "node-a",
        to: "/estate/nodes/node-a",
        flag: null,
        children: [vm(9001, "demo-web"), vm(9002, "demo-db")],
      },
    ],
  };
  return { useEstateTree: (enabled: boolean) => (enabled ? tree : null) };
});

vi.mock("../app/lib/qa-review", () => ({
  listConversations: () =>
    Promise.resolve({
      items: [
        {
          conversationId: "c1",
          firstQuestion: "How do I restart demo-web",
          lastTurnAt: "2026-12-01T10:00:00Z",
          turnCount: 2,
        },
      ],
      nextCursor: null,
    }),
}));

const harness: { api: ReturnType<typeof useAssistant>; path: string } = {
  api: undefined as never,
  path: "",
};
function Probe() {
  harness.api = useAssistant();
  harness.path = `${useLocation().pathname}${useLocation().search}`;
  return null;
}

function Frame() {
  return (
    <AssistantProvider initialMode="docked">
      <Probe />
      <input aria-label="Outside field" />
      <CommandBar />
      <Outlet />
    </AssistantProvider>
  );
}

const vm = { vmid: 9001, name: "demo-web", node: "node-a", status: "running", lock: null };

function setup(path = "/estate") {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Frame />,
        children: [
          { path: "estate", element: <p>Estate page</p> },
          { path: "inbox", element: <p>Inbox page</p> },
          { path: "estate/reports/backups", element: <p>Backups report</p> },
          { path: "estate/reports/drift", element: <p>Drift report</p> },
          { path: "ask", element: <p>Ask page</p> },
          { path: "agents", element: <p>Agents page</p> },
          { path: "agents/reports/:id", element: <p>Digest page</p> },
          {
            path: "estate/vms/:vmid",
            loader: () => ({ vm, stale: false, canBackUp: true, tabs: ["overview", "snapshots"] }),
            element: <Outlet />,
            children: [
              { index: true, element: <p>VM page</p> },
              { path: "snapshots", element: <p>Snapshots page</p> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const dialog = () => screen.queryByRole("dialog");
const box = () => screen.getByRole("combobox", { name: "Go to, run or ask" });

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn(() => Promise.reject(new Error("no network in this test")));
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A route with a loader renders nothing until the loader resolves, so the CommandBar (and its
// window keydown listener) is not mounted yet. Wait for the header trigger before pressing keys,
// or the key is dispatched to nothing and lost.
async function openWithKeys(key = "{Control>}k{/Control}") {
  await screen.findByRole("button", { name: "Go to, run or ask" });
  await userEvent.keyboard(key);
  await screen.findByRole("dialog");
}

describe("open and close (D6)", () => {
  it("opens with Ctrl+K from inside an input, focuses the field, and Escape returns focus", async () => {
    setup();
    const outside = await screen.findByLabelText("Outside field");
    outside.focus();
    await openWithKeys();
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard("{Escape}");
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it("opens with Cmd+K and toggles closed with Ctrl+K while open", async () => {
    setup();
    await openWithKeys("{Meta>}k{/Meta}");
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(dialog()).toBeNull();
  });

  it("opens from the header field, which keeps its accessible name", async () => {
    setup();
    const field = await screen.findByRole("button", { name: "Go to, run or ask" });
    await userEvent.click(field);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(field);
  });
});

describe("combobox keyboard (D6)", () => {
  it("is a combobox over a listbox; arrows, Home and End move the active option", async () => {
    setup();
    await openWithKeys();
    const input = box();
    const list = screen.getByRole("listbox", { name: "Results" });
    expect(input.getAttribute("aria-controls")).toBe(list.id);
    const options = within(list).getAllByRole("option");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
    await userEvent.keyboard("{ArrowDown}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    await userEvent.keyboard("{End}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[options.length - 1]?.id);
    await userEvent.keyboard("{Home}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
  });

  it("does not make group headings focusable options", async () => {
    setup();
    await openWithKeys();
    const heading = screen.getByText("Go to");
    expect(heading.getAttribute("role")).toBe("presentation");
    expect(heading.getAttribute("tabindex")).toBeNull();
  });
});

describe("Go to (D1, D4)", () => {
  it("lists demo-web first for demo-w and Enter opens its page", async () => {
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("demo-w");
    const first = within(screen.getByRole("listbox")).getAllByRole("option")[0];
    expect(first?.textContent).toContain("demo-web");
    expect(first?.textContent).toContain("/estate/vms/9001");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/estate/vms/9001"));
    expect(dialog()).toBeNull();
  });

  it("lists demo-web under Go to for 'Jump to vm-9001' and Enter opens it (spec 095)", async () => {
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.click(box());
    await userEvent.paste("Jump to vm-9001");
    const first = within(screen.getByRole("listbox")).getAllByRole("option")[0];
    expect(first?.textContent).toContain("demo-web");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/estate/vms/9001"));
  });

  it("finds the Backups report under Reports and opens it", async () => {
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("backups");
    expect(screen.getByText("Reports")).toBeTruthy();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/estate/reports/backups"));
  });

  it("lists Schedules and New schedule for schedule and opens the form link (spec 100)", async () => {
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("schedule");
    expect(screen.getByRole("option", { name: /^Schedules/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("option", { name: /^New schedule/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
    expect(router.state.location.search).toBe("?new=schedule");
  });

  it("opens the latest digest for digest, else the Reports section (spec 100)", async () => {
    fetchSpy.mockImplementation((input: unknown) =>
      String(input) === "/api/agents/reports"
        ? Promise.resolve(
            Response.json({
              reports: [
                {
                  id: "urn:infra-plane:agent-report:r2",
                  kind: "weekly-digest",
                  period: {
                    start: "2026-12-04T07:00:00.000Z",
                    end: "2026-12-11T07:00:00.000Z",
                    timeZone: "UTC",
                  },
                  counts: [],
                  headline: null,
                  model: null,
                  note: null,
                  createdAt: "2026-12-11T07:00:05.000Z",
                },
              ],
              nextCursor: null,
            }),
          )
        : Promise.reject(new Error("no network in this test")),
    );
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("digest");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: /^Weekly digest/ })).toBeTruthy(),
    );
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/agents/reports/${encodeURIComponent("urn:infra-plane:agent-report:r2")}`,
      ),
    );
  });

  it("opens the Reports section for digest when no report exists (spec 100)", async () => {
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("digest");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
    expect(router.state.location.hash).toBe("#reports");
  });

  it("finds the Drift report under Reports and opens it (spec 056)", async () => {
    const { router } = setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("drift");
    expect(screen.getByText("Reports")).toBeTruthy();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/estate/reports/drift"));
  });

  it("shows recent conversations and pages for an empty query", async () => {
    setup("/inbox");
    await openWithKeys();
    expect(await screen.findByRole("option", { name: /How do I restart demo-web/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Inbox/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Ask:/ })).toBeNull();
  });

  it("finds a VM tab when the query names it", async () => {
    setup("/inbox");
    await openWithKeys();
    await userEvent.keyboard("demo-web snap");
    expect(screen.getByRole("option", { name: /demo-web Snapshots/ })).toBeTruthy();
  });
});

describe("scope chip and Run (D2, D5)", () => {
  it("names the VM in a chip and lists its actions marked 'makes a plan'", async () => {
    setup("/estate/vms/9001");
    await openWithKeys();
    const chip = await screen.findByRole("button", { name: /Scope: demo-web/ });
    expect(chip).toBeTruthy();
    const run = screen
      .getAllByRole("option")
      .filter((o) => o.textContent?.includes("makes a plan"));
    expect(run.map((o) => o.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Shut down"),
        expect.stringContaining("Reboot"),
        expect.stringContaining("Back up now"),
        expect.stringContaining("Take a snapshot"),
      ]),
    );
  });

  it("removes the chip with Backspace in an empty field, and with its button", async () => {
    setup("/estate/vms/9001");
    await openWithKeys();
    await screen.findByRole("button", { name: /Scope: demo-web/ });
    await userEvent.keyboard("{Backspace}");
    expect(screen.queryByRole("button", { name: /Scope:/ })).toBeNull();
    expect(screen.queryByText("makes a plan")).toBeNull();
  });

  it("ranks the scope VM's tabs first", async () => {
    setup("/estate/vms/9001");
    await openWithKeys();
    await userEvent.keyboard("snap");
    const first = screen.getAllByRole("option")[0];
    expect(first?.textContent).toContain("demo-web Snapshots");
  });

  it("navigates to the VM page with ?run=reboot and sends no non-GET request", async () => {
    const { router } = setup("/estate/vms/9001/snapshots");
    await openWithKeys();
    await userEvent.keyboard("reboot");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(harness.path).toBe("/estate/vms/9001?run=reboot"));
    expect(router.state.location.search).toBe("?run=reboot");
    const writes = fetchSpy.mock.calls.filter(
      ([, init]) => (init?.method ?? "GET").toUpperCase() !== "GET",
    );
    expect(writes).toEqual([]);
  });

  it("never sends a non-GET request for any result", async () => {
    const { router } = setup("/estate/vms/9001");
    for (const text of ["reboot", "shut", "back up", "snapshot", "demo-db", "why?"]) {
      await router.navigate("/estate/vms/9001");
      await openWithKeys();
      await userEvent.keyboard(text);
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(dialog()).toBeNull());
    }
    const writes = fetchSpy.mock.calls.filter(
      ([, init]) => (init?.method ?? "GET").toUpperCase() !== "GET",
    );
    expect(writes).toEqual([]);
  });
});

describe("Ask (D3)", () => {
  it("shows Ask: <text> for a question and hands it to the assistant", async () => {
    setup("/estate/vms/9001");
    await openWithKeys();
    await userEvent.keyboard("why is demo-db flagged?");
    const row = screen.getByRole("option", { name: /Ask: why is demo-db flagged\?/ });
    expect(row).toBeTruthy();
    await userEvent.keyboard("{ArrowDown}".repeat(20));
    await userEvent.click(row);
    expect(harness.api.pendingAsk?.text).toBe("why is demo-db flagged?");
    expect(harness.api.open).toBe(true);
  });

  it("makes the Ask row the only result when nothing matches", async () => {
    setup();
    await openWithKeys();
    await userEvent.keyboard("zzzz qqqq");
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain("Ask: zzzz qqqq");
  });
});

describe("VM Overview ?run= (D2)", () => {
  function overview(search: string, vmOver: Partial<typeof vm> = {}, stale = false) {
    const router = createMemoryRouter(
      [
        {
          path: "/estate/vms/:vmid",
          element: (
            <>
              <button type="button" data-run="reboot">
                Reboot demo-web
              </button>
              <Outlet
                context={{
                  vm: {
                    ...vm,
                    ...vmOver,
                    cpu: { count: 1, used: 0 },
                    memory: { used: 1, max: 2 },
                    disk: { max: 1 },
                    uptimeSec: 1,
                  },
                  stale,
                  confirmedAt: null,
                  canBackUp: true,
                  stacks: [],
                }}
              />
            </>
          ),
          children: [{ index: true, element: <VmOverview /> }],
        },
      ],
      { initialEntries: [`/estate/vms/9001${search}`] },
    );
    return render(<RouterProvider router={router} />);
  }

  it("shows the one-line prompt and focuses the built button, posting nothing", async () => {
    overview("?run=reboot");
    expect(await screen.findByText("Plan a reboot of demo-web?")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reboot demo-web" })),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("focuses the Actions menu when the action sits inside it (spec 142)", async () => {
    const router = createMemoryRouter(
      [
        {
          path: "/estate/vms/:vmid",
          element: (
            <>
              <button type="button" data-run-menu="">
                Actions for demo-web
              </button>
              <Outlet
                context={{
                  vm: {
                    ...vm,
                    cpu: { count: 1, used: 0 },
                    memory: { used: 1, max: 2 },
                    disk: { max: 1 },
                    uptimeSec: 1,
                  },
                  stale: false,
                  confirmedAt: null,
                  canBackUp: true,
                  stacks: [],
                }}
              />
            </>
          ),
          children: [{ index: true, element: <VmOverview /> }],
        },
      ],
      { initialEntries: ["/estate/vms/9001?run=reboot"] },
    );
    render(<RouterProvider router={router} />);
    expect(await screen.findByText("Plan a reboot of demo-web?")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Actions for demo-web" }),
      ),
    );
  });

  it("shows nothing without ?run=", async () => {
    overview("");
    await screen.findByRole("heading", { name: "What runs here" });
    expect(screen.queryByText(/Plan a/)).toBeNull();
  });

  it("says so when the action is not available now", async () => {
    overview("?run=reboot", {}, true);
    expect(await screen.findByText(/not available for demo-web now/)).toBeTruthy();
  });
});
