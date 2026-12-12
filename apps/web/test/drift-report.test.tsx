// Spec 056 T009: the Drift report page. api is not touched: the route's loaderData is handed in.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { SIGNED_OUT } from "../app/lib/api";
import DriftReport, { handle } from "../app/routes/estate.reports.drift";
import { BAD_SOURCE, driftReport, EMPTY_DRIFT, IMAGE_DRIFT, SOURCE } from "./drift-fixtures";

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

  it("shows one row per stack with Declared and Running pills, worst first as served", async () => {
    renderPage(driftReport());
    await screen.findByRole("heading", { name: "Drift", level: 1 });
    const table = screen.getByRole("table", { name: "Stacks" });
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual(["Stack", "Declared", "Running"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual([
      "demo-shop",
      "scratch",
      "demo-wiki",
      "demo-blog",
    ]);
    const pills = (row: HTMLElement) =>
      Array.from(row.querySelectorAll('[data-slot="status-badge"]')).map((p) => [
        p.getAttribute("data-family"),
        p.getAttribute("data-state"),
      ]);
    expect(pills(rows[0] as HTMLElement)).toEqual([
      ["Drift", "in-sync"],
      ["Drift", "drifted"],
    ]);
    expect(pills(rows[1] as HTMLElement)).toEqual([
      ["Drift", "missing"],
      ["Drift", "drifted"],
    ]);
  });

  it("adds the On host column only when an on-host source reports", async () => {
    renderPage(driftReport({ stacks: [{ ...IMAGE_DRIFT, onHost: "drifted" }] }));
    const table = await screen.findByRole("table", { name: "Stacks" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Stack", "Declared", "On host", "Running"]);
  });

  it("expands a row to its findings", async () => {
    const user = userEvent.setup();
    renderPage(driftReport());
    const row = (await screen.findByRole("row", { name: /demo-shop/ })) as HTMLElement;
    expect(screen.queryByText(/declared registry.example.internal\/web:1.4/)).toBeNull();
    await user.click(within(row).getByRole("button", { name: "Show findings for demo-shop" }));
    expect(
      screen.getByText(
        "web: declared registry.example.internal/web:1.4, running registry.example.internal/web:1.5",
      ),
    ).toBeTruthy();
    const list = screen.getByRole("list", { name: "Findings for demo-shop" });
    expect(within(list).getByText("image-differs")).toBeTruthy();
    expect(within(list).getByText("repo")).toBeTruthy();
  });

  it("links each stack to its Changes tab", async () => {
    renderPage(driftReport());
    const row = await screen.findByRole("row", { name: /demo-shop/ });
    expect(within(row).getByRole("link", { name: "demo-shop" }).getAttribute("href")).toBe(
      "/estate/stacks/docker-example-01%2Fdemo-shop/changes",
    );
  });

  it("has a sources line naming each source, its adapter and role, and the file that failed", async () => {
    renderPage(driftReport({ sources: [SOURCE, BAD_SOURCE] }));
    const line = await screen.findByRole("list", { name: "Sources" });
    const first = within(line).getAllByRole("listitem")[0];
    expect(first?.textContent).toContain("repo");
    expect(first?.textContent).toContain("iac-dir");
    expect(first?.textContent).toContain("declared");
    expect(line.textContent).toContain("services/docker-example-01/demo-wiki/compose.yaml line 4");
  });

  it("points an empty deployment at docs/desired-state.md", async () => {
    renderPage(EMPTY_DRIFT);
    expect(await screen.findByText(/No desired-state source is configured/)).toBeTruthy();
    expect(screen.getByText(/docs\/desired-state\.md/)).toBeTruthy();
  });

  it("says when every stack is in sync", async () => {
    renderPage(driftReport({ stacks: [driftReport().stacks[3] as never] }));
    expect(await screen.findByText("Nothing has drifted.")).toBeTruthy();
  });

  it("shows the sign-in card when signed out", async () => {
    renderPage(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });
});
