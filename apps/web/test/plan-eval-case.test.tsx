// Spec 176 T004: a rejected plan offers "Make eval case"; a pending or applied one does not. The
// draft is made from the plan's id, and nothing else is sent.
import { planReboot } from "@infra-plane/ui/lib/fixtures";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanDetail } from "../app/lib/api";
import PlanPage from "../app/routes/plans.$id";

const ID = planReboot.id;
const plan = (status: string) =>
  ({ ...planReboot, status, expiresAt: "2099-01-01T00:00:00Z" }) as unknown as PlanDetail;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const renderPage = (p: PlanDetail) => {
  const props = { loaderData: p } as unknown as React.ComponentProps<typeof PlanPage>;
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
beforeEach(() => vi.stubGlobal("EventSource", IdleEventSource));
afterEach(() => vi.unstubAllGlobals());

describe("Make eval case on the plan page", () => {
  it("is offered on a rejected plan and posts the plan's id", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "POST") calls.push({ url, body: JSON.parse(String(init.body)) });
        if (url === "/api/evals/drafts") {
          return json(
            {
              id: "d1",
              version: 1,
              createdAt: "2026-12-12T12:00:00.000Z",
              updatedAt: "2026-12-12T12:00:00.000Z",
              kind: "task",
              case: { id: "plan-1", kind: "task", prompt: "Restart demo-web.", expect: [] },
              source: { conversationId: "c1", answerId: "a1", planId: ID, auditSeq: 3 },
              issues: [{ path: "expect", message: "too small" }],
              addedTo: null,
              writableSets: [],
            },
            201,
          );
        }
        return json({ error: { code: "not-found", message: "no" } }, 404);
      }),
    );
    renderPage(plan("rejected"));
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    await screen.findByRole("textbox", { name: "Case JSON" });
    await waitFor(() =>
      expect(calls).toEqual([{ url: "/api/evals/drafts", body: { from: "plan", planId: ID } }]),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("expect");
  });

  it("is not offered on a plan that was not rejected", async () => {
    renderPage(plan("pending"));
    await screen.findByRole("button", { name: /^Approve and run/ });
    expect(screen.queryByRole("button", { name: "Make eval case" })).toBeNull();
  });
});
