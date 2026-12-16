// Spec 056 T009: the Drift report page. api is not touched: the route's loaderData is handed in.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { SIGNED_OUT } from "../app/lib/api";
import DriftReport, { handle } from "../app/routes/estate.reports.drift";
import { BAD_SOURCE, driftReport, EMPTY_DRIFT, IN_SYNC, SOURCE } from "./drift-fixtures";

afterEach(cleanup);

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = DriftReport as unknown as Loose;

function renderPage(loaderData: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "estate/reports/drift", element: <Page loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: ["/estate/reports/drift"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Drift report", () => {
  it("declares its view and its assist profile", () => {
    expect(handle.assist).toBe("estate.drift");
    expect(handle.view(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "estate:drift",
      name: "Drift",
    });
  });

  it("opens on Needs you with the sentence and what differs for each stack in words", async () => {
    renderPage(driftReport());
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "1 of 4 stacks match what is declared. 2 need you.",
    );
    const rows = Array.from(document.querySelectorAll('[data-slot="report-row"]'));
    expect(rows.map((r) => r.getAttribute("data-subject"))).toEqual([
      "docker-example-01/demo-shop",
      "docker-example-01/scratch",
    ]);
    expect(rows[0]?.textContent).toContain(
      "web: declared registry.example.internal/web:1.4, running registry.example.internal/web:1.5.",
    );
    expect(rows[1]?.textContent).toContain("Running here and declared nowhere.");
  });

  it("links each stack to its Changes tab, where the findings and units are", async () => {
    renderPage(driftReport());
    const row = await screen.findByRole("link", { name: /demo-shop/ });
    expect(row.getAttribute("href")).toBe("/estate/stacks/docker-example-01%2Fdemo-shop/changes");
    // The old expandable findings are gone: the detail is one click away.
    expect(screen.queryByRole("button", { name: /findings for/ })).toBeNull();
  });

  it("lists every stack under All, saying which match", async () => {
    renderPage(driftReport());
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    await userEvent.click(screen.getByRole("tab", { name: /All/ }));
    // The All tab renders after the ?tab= navigation settles.
    await waitFor(() =>
      expect(document.querySelectorAll('[data-slot="report-row"]')).toHaveLength(4),
    );
    const blog = document.querySelector('[data-subject="docker-example-01/demo-blog"]');
    expect(blog?.textContent).toContain("Matches what is declared");
    expect(blog?.getAttribute("data-flagged")).toBeNull();
  });

  it("shows a config check that failed or found changes as what differs", async () => {
    const check = {
      id: "chk-1",
      startedAt: "2026-12-12T09:00:00Z",
      finishedAt: "2026-12-12T09:01:00Z",
      outcome: "ok",
      scheduleRunId: null,
      error: null,
      stacks: [
        {
          key: "docker-example-01/demo-blog",
          stack: IN_SYNC,
          config: { state: "failed", reason: "runner timed out", diff: null, revision: null },
          skipped: null,
        },
      ],
      workspaces: [],
      reconcile: [],
    };
    renderPage({ ...driftReport(), loadedCheck: { check, scheduleId: null } });
    const row = await screen.findByText(/The config check failed: runner timed out\./);
    expect(row).toBeTruthy();
    expect(screen.getByTestId("report-sentence").textContent).toContain("3 need you.");
  });

  it("folds the sources, naming each with its adapter and role, and the file that failed", async () => {
    renderPage(driftReport({ sources: [SOURCE, BAD_SOURCE] }));
    const line = await screen.findByTestId("drift-sources");
    expect(line.textContent).toContain("from 2 sources");
    expect(line.textContent).toContain("repo");
    expect(line.textContent).toContain("iac-dir, declared");
    expect(line.textContent).toContain("services/docker-example-01/demo-wiki/compose.yaml line 4");
    expect(screen.getByRole("alert").textContent).toContain("broken");
  });

  it("points an empty deployment at docs/desired-state.md", async () => {
    renderPage(EMPTY_DRIFT);
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "No desired-state source is configured.",
    );
    expect(screen.getByText(/docs\/desired-state\.md/)).toBeTruthy();
  });

  it("says when every stack is in sync", async () => {
    renderPage(driftReport({ stacks: [IN_SYNC] }));
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "1 of 1 stack matches what is declared. Nothing needs you.",
    );
    expect(screen.getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows the sign-in card when signed out", async () => {
    renderPage(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });
});
