// Spec 144: the plans list is tabs that open on "Needs you"; a row is the brief's title and first
// fact, who and when. `?status=` keeps working by selecting the tab that holds the status.
import { planReboot } from "@infra-plane/ui/lib/fixtures";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Plan } from "../app/lib/api";
import { tabForStatus } from "../app/lib/plans-tabs";
import PlansPage from "../app/routes/plans";

const NOW = Date.parse("2026-12-16T12:00:00Z");

function plan(id: string, status: string, extra: Partial<Plan> = {}): Plan {
  return {
    ...planReboot,
    id,
    status,
    createdAt: "2026-12-16T11:00:00Z",
    brief: {
      title: `Title of ${id}`,
      sentence: "One sentence.",
      facts: [
        { label: "Now", value: `fact of ${id}` },
        { label: "Then", value: "second" },
        { label: "Last", value: "third" },
      ],
    },
    ...extra,
  } as unknown as Plan;
}

const PLANS: Plan[] = [
  plan("p-pending", "pending"),
  plan("p-approved", "approved"),
  plan("p-applying", "applying"),
  plan("p-applied", "applied"),
  plan("p-rejected", "rejected"),
  plan("p-expired", "expired"),
  plan("p-invalid", "invalid"),
];

function renderAt(url: string, plans: Plan[] = PLANS) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ plans, nextCursor: null })),
  );
  const props = {
    loaderData: { plans, nextCursor: null },
  } as unknown as React.ComponentProps<typeof PlansPage>;
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/plans",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        element: <PlansPage {...props} />,
        HydrateFallback: () => null,
      },
    ],
    { initialEntries: [url] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const panel = () => screen.getByRole("tabpanel");
const rowsOf = () => within(panel()).queryAllByRole("link");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  return () => vi.useRealTimers();
});

describe("tabForStatus", () => {
  it.each([
    ["pending", "needs"],
    ["approved", "needs"],
    ["applying", "running"],
    ["applied", "finished"],
    ["rejected", "notrun"],
    ["expired", "notrun"],
    ["invalid", "notrun"],
    ["needs", "needs"],
    ["all", "all"],
  ])("%s selects %s", (status, tab) => {
    expect(tabForStatus(status)).toBe(tab);
  });

  it("knows nothing of any other value", () => {
    expect(tabForStatus("bogus")).toBeNull();
    expect(tabForStatus("")).toBeNull();
  });
});

describe("the plans list", () => {
  it("opens on Needs you, the only tab with a count", async () => {
    renderAt("/plans");
    const tabs = await screen.findAllByRole("tab");
    // Only Needs you carries a number (and its spoken form); no other tab does.
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Needs you22 need you",
      "Running",
      "Finished",
      "Not run",
      "All",
    ]);
    expect(screen.getByRole("tab", { name: /Needs you/ }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(rowsOf().map((a) => a.getAttribute("href"))).toEqual([
      "/plans/p-pending",
      "/plans/p-approved",
    ]);
  });

  it("shows the brief's title and first fact, who and when, not the action id", async () => {
    renderAt("/plans");
    const row = (await screen.findAllByRole("link"))
      .filter((a) => a.getAttribute("href") === "/plans/p-pending")
      .at(0) as HTMLElement;
    expect(row.textContent).toContain("Title of p-pending");
    expect(row.textContent).toContain("Now: fact of p-pending");
    expect(row.textContent).toContain("1h 0m ago");
    expect(row.textContent).not.toContain(planReboot.action);
    expect(within(row).getByText("1h 0m ago").closest("time")?.getAttribute("title")).toBeTruthy();
  });

  it("shows the action and target for a plan without a brief", async () => {
    renderAt("/plans?status=all", [plan("p-old", "pending", { brief: undefined })]);
    const row = await screen.findByRole("link", { name: /p-old|reboot/i });
    expect(row.textContent).toContain(planReboot.action);
  });

  it("opens a tab on click and keeps it in the URL", async () => {
    const { router } = renderAt("/plans");
    fireEvent.click(await screen.findByRole("tab", { name: /Running/ }));
    await waitFor(() =>
      expect(rowsOf().map((a) => a.getAttribute("href"))).toEqual(["/plans/p-applying"]),
    );
    await waitFor(() => expect(router.state.location.search).toBe("?status=running"));
  });

  it("an old ?status= value selects the tab that holds it", async () => {
    renderAt("/plans?status=expired");
    await screen.findAllByRole("tab");
    expect(screen.getByRole("tab", { name: /Not run/ }).getAttribute("aria-selected")).toBe("true");
    expect(rowsOf().map((a) => a.getAttribute("href"))).toEqual([
      "/plans/p-rejected",
      "/plans/p-expired",
      "/plans/p-invalid",
    ]);
  });

  it("opens on All, and says so in one line, when nothing needs you", async () => {
    renderAt("/plans", [plan("p-applied", "applied")]);
    await screen.findAllByRole("tab");
    expect(screen.getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
    expect(within(panel()).getByText("Nothing needs you.")).toBeTruthy();
  });

  it("says a tab is empty in one line", async () => {
    renderAt("/plans?status=running", [plan("p-pending", "pending")]);
    await screen.findAllByRole("tab");
    expect(within(panel()).getByText("No plans here.")).toBeTruthy();
  });

  it("keeps the VM filter and reloads the list from the server with it", async () => {
    renderAt("/plans");
    const input = await screen.findByLabelText("VM");
    fireEvent.change(input, { target: { value: "9001" } });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    await waitFor(() => {
      const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls;
      expect(calls.some(([u]) => String(u).includes("vmid=9001"))).toBe(true);
    });
  });
});
