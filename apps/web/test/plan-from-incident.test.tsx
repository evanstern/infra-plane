// Spec 066 D7: a plan opened from an incident page arrives with `?incident=<id>` and links back.
import { planReboot } from "@infra-plane/ui/lib/fixtures";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import type { PlanDetail } from "../app/lib/api";
import PlanPage from "../app/routes/plans.$id";
import { INCIDENT_ID } from "./incident-fixtures";

const plan = {
  ...planReboot,
  id: "plan-demo-0042",
  version: 1,
  status: "pending",
  expiresAt: "2099-01-01T00:00:00Z",
} as unknown as PlanDetail;

function renderAt(url: string) {
  const props = { loaderData: plan } as unknown as React.ComponentProps<typeof PlanPage>;
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/plans/:id",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        element: <PlanPage {...props} />,
        HydrateFallback: () => null,
      },
    ],
    { initialEntries: [url] },
  );
  return render(<RouterProvider router={router} />);
}

describe("a plan opened from an incident", () => {
  it("links back to the incident", async () => {
    renderAt(`/plans/plan-demo-0042?incident=${INCIDENT_ID}`);
    const link = await screen.findByRole("link", { name: "its incident" });
    expect(link.getAttribute("href")).toBe(`/incidents/${INCIDENT_ID}`);
  });

  it("shows no link for a plan opened elsewhere, or for a value that is not an incident id", async () => {
    renderAt("/plans/plan-demo-0042?incident=../../etc");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "its incident" })).toBeNull();
  });
});
