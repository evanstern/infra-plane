// Spec 066 phase 2: Declare incident from an Inbox item, including the alert group's suggestion
// (`?declare=incident`). The Inbox routes run over the stateful fake; the declare call is observed.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  createMemoryRouter,
  Outlet,
  RouterProvider,
  useLoaderData,
  useLocation,
} from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantProvider } from "../app/components/assistant/assistant-provider";
import * as Layout from "../app/routes/inbox";
import * as ItemRoute from "../app/routes/inbox.$item";
import { createFakeInbox, FAILED_ITEM, type FakeInbox, NOW } from "./inbox-fixture";
import { INCIDENT_ID, incidentFixture } from "./incident-fixtures";

const GROUP_ITEM = {
  ...FAILED_ITEM,
  id: "alert.group:group-1",
  kind: "alert.group",
  pill: { family: "Check", state: "down" },
  title: "2 alerts on demo-web",
  secondary: { label: "Declare incident", href: "/inbox/alert.group%3Agroup-1?declare=incident" },
};
const PLAIN_GROUP_ITEM = { ...GROUP_ITEM, id: "alert.group:group-2", secondary: null };
const INCIDENT_ITEM = {
  ...FAILED_ITEM,
  id: `incident.open:${INCIDENT_ID}`,
  kind: "incident.open",
  pill: { family: "Incident", state: "open" },
  title: "demo-web is down",
  action: { label: "Acknowledge", href: `/incidents/${INCIDENT_ID}?acknowledge=1` },
  secondary: { label: "Open incident", href: `/incidents/${INCIDENT_ID}` },
};

function withLoaderData(Page: unknown): React.ComponentType {
  const Component = Page as React.ComponentType<{ loaderData: unknown }>;
  return function Wrapped() {
    return <Component loaderData={useLoaderData()} />;
  };
}
function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}</output>;
}

function Frame() {
  return (
    <AssistantProvider initialMode="docked">
      <Outlet />
      <Where />
    </AssistantProvider>
  );
}

let declared: unknown[] = [];

function mount(path: string, fake: FakeInbox) {
  declared = [];
  const inboxFetch = fake.fetch;
  vi.stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/incidents" && init?.method === "POST") {
      declared.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(incidentFixture()), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }
    return inboxFetch(input, init);
  }) as typeof fetch);
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        Component: Frame,
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "inbox",
            Component: withLoaderData(Layout.default),
            loader: Layout.clientLoader,
            handle: Layout.handle,
            children: [
              {
                path: ":item",
                Component: withLoaderData(ItemRoute.default),
                loader: ItemRoute.clientLoader as never,
                handle: ItemRoute.handle,
              },
            ],
          },
          { path: "incidents/:id", element: <p>Incident page</p> },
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

const itemPath = (id: string) => `/inbox/${encodeURIComponent(id)}`;

describe("Declare incident from an Inbox item", () => {
  it("offers Declare on any item, previews what it groups, and declares with the item as source", async () => {
    const user = userEvent.setup();
    const router = mount(itemPath(FAILED_ITEM.id), createFakeInbox([FAILED_ITEM]));
    await user.click(await screen.findByRole("button", { name: "Declare incident" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/under a new incident/)).toBeTruthy();
    expect(within(dialog).getByText("demo-db")).toBeTruthy();
    const title = within(dialog).getByLabelText("Title") as HTMLInputElement;
    expect(title.value).toBe(FAILED_ITEM.title);
    expect((within(dialog).getByLabelText("Severity") as HTMLSelectElement).value).toBe("critical");
    expect(declared).toEqual([]);

    await user.clear(title);
    await user.click(title);
    await user.paste("demo-db backup is broken");
    await user.selectOptions(within(dialog).getByLabelText("Severity"), "warning");
    await user.click(within(dialog).getByRole("button", { name: "Declare" }));
    await waitFor(() =>
      expect(declared).toEqual([
        { title: "demo-db backup is broken", severity: "warning", from: FAILED_ITEM.id },
      ]),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/incidents/${INCIDENT_ID}`));
  });

  it("will not declare without a title", async () => {
    const user = userEvent.setup();
    mount(itemPath(FAILED_ITEM.id), createFakeInbox([FAILED_ITEM]));
    await user.click(await screen.findByRole("button", { name: "Declare incident" }));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByLabelText("Title"));
    await user.click(within(dialog).getByRole("button", { name: "Declare" }));
    expect(within(dialog).getByText("Give the incident a title.")).toBeTruthy();
    expect(declared).toEqual([]);
  });

  it("cancels without writing anything", async () => {
    const user = userEvent.setup();
    mount(itemPath(FAILED_ITEM.id), createFakeInbox([FAILED_ITEM]));
    await user.click(await screen.findByRole("button", { name: "Declare incident" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(declared).toEqual([]);
  });

  it("makes the suggestion on an alert group the one Declare button, and opens the dialog on arrival", async () => {
    const fake = createFakeInbox([GROUP_ITEM as never]);
    mount(`${itemPath(GROUP_ITEM.id)}?declare=incident`, fake);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    // The dialog is modal, so the page behind it is hidden from the accessibility tree.
    const opener = screen.getAllByRole("button", { name: "Declare incident", hidden: true });
    expect(opener.filter((b) => b.closest("[role=dialog]") === null)).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Declare incident", hidden: true })).toBeNull();
  });

  it("opens the dialog from the suggestion button without a second Declare button", async () => {
    const user = userEvent.setup();
    mount(itemPath(GROUP_ITEM.id), createFakeInbox([GROUP_ITEM as never]));
    const buttons = await screen.findAllByRole("button", { name: "Declare incident" });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0] as HTMLElement);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("offers Declare on an alert group that has no suggestion yet", async () => {
    mount(itemPath(PLAIN_GROUP_ITEM.id), createFakeInbox([PLAIN_GROUP_ITEM as never]));
    expect(await screen.findByRole("button", { name: "Declare incident" })).toBeTruthy();
  });

  it("does not offer Declare on an incident item, and links its actions to the incident page", async () => {
    mount(itemPath(INCIDENT_ITEM.id), createFakeInbox([INCIDENT_ITEM as never]));
    expect(await screen.findByRole("link", { name: "Acknowledge" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Declare incident" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open incident" }).getAttribute("href")).toBe(
      `/incidents/${INCIDENT_ID}`,
    );
  });
});
