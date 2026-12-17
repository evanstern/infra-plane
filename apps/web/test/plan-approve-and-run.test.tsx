// Spec 146 T003 (ADR-0130): the plan page's Approve and run is two gate calls in order; a refused
// apply leaves the plan approved with the band and the reason; Approve only then Run now is the
// same two calls on two presses; a destructive plan is never offered Approve and run.
import { planReboot, planRollback } from "@infra-plane/ui/lib/fixtures";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanDetail } from "../app/lib/api";
import PlanPage from "../app/routes/plans.$id";

const ID = planReboot.id;
const pending = { ...planReboot, expiresAt: "2099-01-01T00:00:00Z" } as unknown as PlanDetail;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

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

/** A gate that moves through the statuses as the calls arrive; `applyRefusal` makes apply fail once. */
const stubGate = (applyRefusal?: { code: string; message: string }) => {
  let status = "pending";
  let refused = false;
  const posts: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "POST") posts.push(url);
      if (method === "POST" && url.endsWith("/approve")) {
        status = "approved";
        return json({ ...pending, status });
      }
      if (method === "POST" && url.endsWith("/apply")) {
        if (applyRefusal && !refused) {
          refused = true;
          return json({ error: applyRefusal }, 409);
        }
        status = "applying";
        return json({ ...pending, status });
      }
      if (url === `/api/plans/${ID}`) return json({ ...pending, status });
      return json({ error: { code: "not-found", message: "no" } }, 404);
    }),
  );
  return posts;
};

class IdleEventSource {
  addEventListener() {}
  close() {}
}
beforeEach(() => vi.stubGlobal("EventSource", IdleEventSource));
afterEach(() => vi.unstubAllGlobals());

describe("Approve and run on the plan page", () => {
  it("approves the version on screen, then applies, in that order", async () => {
    const posts = stubGate();
    renderPage(pending);
    await userEvent.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts).toEqual([`/api/plans/${ID}/approve`, `/api/plans/${ID}/apply`]);
  });

  it("leaves the plan approved with the band and the reason when the apply is refused", async () => {
    const posts = stubGate({ code: "drift", message: "The VM changed after the plan was made." });
    renderPage(pending);
    await userEvent.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    await screen.findByText("Approved. Nothing has run yet.");
    await screen.findByText(/It was not run: The VM changed after the plan was made\./);
    expect(posts).toEqual([`/api/plans/${ID}/approve`, `/api/plans/${ID}/apply`]);
    // Run now is the same apply call, on its own press.
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(posts[2]).toBe(`/api/plans/${ID}/apply`);
  });

  it("Approve only makes one call and shows the band; Run now then applies", async () => {
    const posts = stubGate();
    renderPage(pending);
    await userEvent.click(await screen.findByRole("button", { name: "Approve only" }));
    await screen.findByText("Approved. Nothing has run yet.");
    expect(posts).toEqual([`/api/plans/${ID}/approve`]);
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    await waitFor(() =>
      expect(posts).toEqual([`/api/plans/${ID}/approve`, `/api/plans/${ID}/apply`]),
    );
  });

  it("never offers Approve and run on a destructive plan", async () => {
    renderPage({ ...planRollback, expiresAt: "2099-01-01T00:00:00Z" } as unknown as PlanDetail);
    await screen.findByRole("button", { name: "Approve rollback" });
    expect(screen.queryByRole("button", { name: /Approve and run/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve only" })).toBeNull();
  });
});
