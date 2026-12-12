// Spec 057 T009: the Secrets page. api is not touched: the route's loaderData is handed in.
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { SIGNED_OUT } from "../app/lib/api";
import SecretsPage, { handle } from "../app/routes/secrets";
import {
  BAD_SOURCE,
  EMPTY_SECRETS,
  FRESH,
  INLINE,
  inventory,
  OVERDUE,
  row,
} from "./secrets-fixtures";

afterEach(cleanup);

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = SecretsPage as unknown as Loose;

function renderPage(loaderData: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "secrets", element: <Page loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: ["/secrets"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Secrets page", () => {
  it("declares its view and its assist profile", () => {
    expect(handle.assist).toBe("secrets");
    expect(handle.view(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "secrets",
      name: "Secrets",
    });
  });

  it("shows one row per secret with a Secret pill, in the order served", async () => {
    renderPage(inventory());
    await screen.findByRole("heading", { name: "Secrets", level: 1 });
    const table = screen.getByRole("table", { name: "Secrets" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]?.textContent)).toEqual([
      "db-password",
      "API_KEY" + "A value is written in a compose file; move it to the secrets manager",
      "session-key",
    ]);
    const badges = within(table)
      .getAllByText(/^(overdue|unmanaged|fresh)$/)
      .map((b) => b.textContent);
    expect(badges).toEqual(["overdue", "unmanaged", "fresh"]);
  });

  it("links a referencing stack and shows the age, the rule and the runbook", async () => {
    renderPage(inventory({ rows: [OVERDUE] }));
    const table = await screen.findByRole("table", { name: "Secrets" });
    const link = within(table).getByRole("link", { name: /demo-shop/ });
    expect(link.getAttribute("href")).toBe("/estate/stacks/docker-example-01%2Fdemo-shop");
    expect(within(table).getByText("200 days")).toBeTruthy();
    expect(within(table).getByText(/every 90 days/)).toBeTruthy();
    expect(within(table).getByRole("link", { name: "Runbook" }).getAttribute("href")).toBe(
      "https://runbooks.example.internal/rotate",
    );
    expect(within(table).getByText("shop/db-password")).toBeTruthy();
  });

  it("flags an inline value as a finding on the row", async () => {
    renderPage(inventory({ rows: [INLINE] }));
    const list = await screen.findByRole("list", { name: "Findings for API_KEY" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });

  it("truncates a long name to the display cap and keeps the full name in the title", async () => {
    const long = `${"a".repeat(60)}`;
    renderPage(inventory({ rows: [row({ name: long })] }));
    const table = await screen.findByRole("table", { name: "Secrets" });
    const shown = within(table).getByTitle(long);
    expect(shown.textContent?.length).toBe(40);
    expect(shown.textContent?.endsWith("…")).toBe(true);
  });

  it("lists each source with its reachability, and its error when it failed", async () => {
    renderPage(inventory({ sources: [BAD_SOURCE], rows: [FRESH] }));
    const sources = await screen.findByRole("list", { name: "Sources" });
    expect(within(sources).getByText("vault")).toBeTruthy();
    expect(within(sources).getByText("offline")).toBeTruthy();
    expect(within(sources).getByText("The secrets manager did not answer.")).toBeTruthy();
  });

  it("points at docs/secrets.md when no source is configured", async () => {
    renderPage(EMPTY_SECRETS);
    expect(await screen.findByText(/No secret source is configured/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Secrets" })).toBeNull();
  });

  it("says so when a source reports nothing", async () => {
    renderPage(inventory({ rows: [] }));
    expect(await screen.findByText("No source reports a secret.")).toBeTruthy();
  });

  it("shows the sign-in card when signed out", async () => {
    renderPage(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });
});
