// Spec 058 T011: the Deploys section of the Changes tab with rollback, and the deploy.failed
// evidence body.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeployHistory } from "../app/components/deploy/deploy-history";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { KEY, NO_RUNNER, PLAN_JSON, record, TWO_DEPLOYS } from "./deploy-fixtures";
import { PLAN_ITEM } from "./inbox-fixture";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const planFetch = (status = 201, body: unknown = PLAN_JSON) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body, { status })),
  );

function renderHistory(deploys: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "changes",
            element: (
              <DeployHistory
                host="docker-example-01"
                stack="demo-shop"
                deploys={deploys as never}
              />
            ),
          },
          { path: "plans/:id", element: <p>plan page</p> },
        ],
      },
    ],
    { initialEntries: ["/changes"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("Deploys on the Changes tab", () => {
  it("lists each deploy with revision, kind, runner, outcome, who and when; the current one is marked", async () => {
    renderHistory(TWO_DEPLOYS);
    const table = await screen.findByRole("table", { name: "Deploy history" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    const first = rows[1] as HTMLElement;
    expect(first.textContent).toContain("3c7d09e8f1a2");
    expect(first.textContent).toContain("current");
    expect(first.textContent).toContain("deploy");
    expect(first.textContent).toContain("demo-runner");
    expect(first.textContent).toContain("Ada Operator");
    expect(first.querySelector('[data-state="succeeded"]')).toBeTruthy();
    expect(within(first).queryByRole("button")).toBeNull();
  });

  it("offers 'Roll back to this' on the earlier one, which makes a rollback plan and opens it", async () => {
    planFetch();
    const router = renderHistory(TWO_DEPLOYS);
    const buttons = await screen.findAllByRole("button", { name: /^Roll back to/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute("aria-label")).toBe("Roll back to 9f2c41ab77d0");
    expect(buttons[0]?.textContent).toContain("makes a plan");
    await userEvent.setup().click(buttons[0] as HTMLElement);
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-9"));
    const init = vi.mocked(fetch).mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      action: "stack.rollback",
      host: "docker-example-01",
      stack: "demo-shop",
      params: { revision: "9f2c41ab77d0e1c3" },
    });
  });

  it("shows a rollback disabled, with the reason, when the source keeps no history", async () => {
    renderHistory({ ...TWO_DEPLOYS, history: false });
    const button = await screen.findByRole("button", { name: /^Roll back to/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/not a git checkout/)).toBeTruthy();
  });

  it("shows a failed deploy with its outcome and no rollback", async () => {
    renderHistory({
      ...TWO_DEPLOYS,
      deploys: [
        record({ id: "f", outcome: "failed", revision: "bad0bad0bad0" }),
        ...TWO_DEPLOYS.deploys,
      ],
    });
    const table = await screen.findByRole("table", { name: "Deploy history" });
    const row = within(table).getAllByRole("row")[1] as HTMLElement;
    expect(row.querySelector('[data-state="failed"]')).toBeTruthy();
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("says when nothing is recorded, and which key turns Deploy on when no runner serves the stack", async () => {
    renderHistory(NO_RUNNER);
    await screen.findByText("No deploy of this stack is recorded.");
    expect(document.querySelector('[data-slot="deploy-hint"]')?.textContent).toContain(
      "docs/deploy-runners.md",
    );
  });

  it("names the runner that serves the stack", async () => {
    renderHistory(TWO_DEPLOYS);
    const section = await screen.findByRole("region", { name: "Deploys" });
    expect(section.textContent).toContain("runner demo-runner (fake)");
  });
});

describe("deploy.failed evidence body", () => {
  const getDeploys = vi.fn();
  beforeEach(() => {
    getDeploys.mockReset();
  });
  const item = { ...PLAN_ITEM, id: `deploy.failed:${KEY}`, kind: "deploy.failed" };

  it("is registered", () => {
    expect(evidenceBodyFor("deploy.failed")).not.toBeNull();
  });

  async function show(response: unknown, status = 200) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(response, { status })),
    );
    const Body = evidenceBodyFor("deploy.failed");
    if (!Body) throw new Error("no body");
    render(
      <MemoryRouter>
        <Body item={item} />
      </MemoryRouter>,
    );
  }

  it("shows the failed deploy's revisions, runner and last events, and the revision to return to", async () => {
    await show({
      ...TWO_DEPLOYS,
      deploys: [
        record({
          id: "f",
          outcome: "failed",
          revision: "bad0bad0bad0",
          previousRevision: "3c7d09e8f1a24b56",
          lastEvents: [
            { seq: 0, at: "2026-12-11T10:00:01Z", kind: "task-start", text: "TASK [pull images]" },
            {
              seq: 1,
              at: "2026-12-11T10:00:02Z",
              kind: "failed",
              text: "web did not become healthy",
            },
          ],
        }),
        ...TWO_DEPLOYS.deploys,
      ],
    });
    const body = await screen.findByRole("list", { name: "Last runner events" });
    expect(
      within(body)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["task-start TASK [pull images]", "failed web did not become healthy"]);
    const section = document.querySelector('[data-slot="deploy-failed-body"]') as HTMLElement;
    expect(section.textContent).toContain("3c7d09e8f1a2 → bad0bad0bad0");
    expect(section.textContent).toContain("demo-runner");
    expect(section.textContent).toContain(
      "last revision that deployed successfully is 3c7d09e8f1a2",
    );
    expect(
      within(section).getByRole("link", { name: "Open the deploy history" }).getAttribute("href"),
    ).toBe("/estate/stacks/docker-example-01%2Fdemo-shop/changes");
  });

  it("says when no deploy is recorded any more, and when the read fails", async () => {
    await show({ ...NO_RUNNER });
    await screen.findByText(/No deploy of the stack is recorded any more/);
    cleanup();
    await show({ error: { code: "internal", message: "boom" } }, 500);
    await screen.findByText(/could not be read/);
  });
});
