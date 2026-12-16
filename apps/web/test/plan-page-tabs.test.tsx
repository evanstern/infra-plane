// Spec 143 T005: the plan page names itself from the brief, falls back to the action text for a
// plan without one, opens the tab its URL hash names, and keeps the trail in the History tab.
import { auditEntries, planApplied, planReboot } from "@infra-plane/ui/lib/fixtures";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanDetail } from "../app/lib/api";
import PlanPage from "../app/routes/plans.$id";

const brief = {
  title: "Restart demo-web",
  sentence: "Restarts demo-web and waits for it to answer.",
  facts: [
    { label: "VM", value: "demo-web", detail: "VMID 9001 on node-a" },
    { label: "Downtime", value: "About a minute" },
    { label: "Touches", value: "Nothing else" },
  ],
};

const renderPage = (plan: PlanDetail) => {
  const props = { loaderData: plan } as unknown as React.ComponentProps<typeof PlanPage>;
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        element: <PlanPage {...props} />,
        HydrateFallback: () => null,
      },
    ],
    { initialEntries: ["/"] },
  );
  return render(<RouterProvider router={router} />);
};

class IdleEventSource {
  addEventListener() {}
  close() {}
}

beforeEach(() => {
  vi.stubGlobal("EventSource", IdleEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("the plan page, spec 143", () => {
  it("is titled by the brief, with the sentence and facts, and a breadcrumb back to the list", async () => {
    renderPage({ ...planReboot, brief, expiresAt: "2099-01-01T00:00:00Z" } as PlanDetail);
    expect(await screen.findByRole("heading", { level: 1, name: "Restart demo-web" })).toBeTruthy();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Plans" }).getAttribute("href")).toBe("/plans");
    expect(screen.getByText(brief.sentence)).toBeTruthy();
    expect(screen.getByText("VMID 9001 on node-a")).toBeTruthy();
  });

  it("falls back to the action text for a plan without a brief", async () => {
    renderPage({ ...planReboot, expiresAt: "2099-01-01T00:00:00Z" } as PlanDetail);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Plan: Reboot the VM" }),
    ).toBeTruthy();
    expect(document.querySelector("[data-slot=brief-facts]")).toBeNull();
  });

  it("opens the tab the URL hash names", async () => {
    window.history.replaceState(null, "", "/#history");
    renderPage(planApplied as PlanDetail);
    const tab = await screen.findByRole("tab", { name: "History" });
    await waitFor(() => expect(tab.getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByText("Approved by")).toBeTruthy();
  });

  it("shows the audit trail under History and no longer as its own card", async () => {
    renderPage({ ...planApplied, trail: auditEntries } as PlanDetail);
    await userEvent.click(await screen.findByRole("tab", { name: "History" }));
    const table = screen.getByRole("table", { name: "Audit trail" });
    expect(within(table).getAllByRole("row")).toHaveLength(auditEntries.length + 1);
    expect(screen.queryByRole("heading", { name: "Trail" })).toBeNull();
  });
});
