// Spec 046 T012: the coverage matrix and the narrow gaps list.
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { CoverageMatrix } from "../app/components/coverage-matrix";
import { COVERAGE } from "./coverage-fixtures";

afterEach(cleanup);

const renderMatrix = (coverage = COVERAGE) =>
  render(
    <MemoryRouter>
      <CoverageMatrix coverage={coverage} />
    </MemoryRouter>,
  );

describe("CoverageMatrix", () => {
  it("shows one row per service against the built columns, in the server's order", () => {
    renderMatrix();
    const table = screen.getByRole("table", { name: "Service coverage" });
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual([
      "Service",
      "Needs you",
      "Monitored",
      "Backed up",
      "Restore-tested",
      "Documented",
      "Image-pinned",
      "Log-capped",
    ]);
    const names = within(table)
      .getAllByRole("rowheader")
      .map((r) => r.textContent);
    expect(names).toEqual(["The shop", "proxy"]);
    expect(within(table).getByRole("link", { name: "The shop" }).getAttribute("href")).toBe(
      "/estate/services/shop",
    );
  });

  it("links Monitored to the Health report and the backup columns to the Backups report", () => {
    renderMatrix();
    const table = screen.getByRole("table", { name: "Service coverage" });
    const link = (name: string) => within(table).getByRole("link", { name }).getAttribute("href");
    expect(link("Monitored")).toBe("/estate/reports/health");
    expect(link("Backed up")).toBe("/estate/reports/backups");
    expect(link("Restore-tested")).toBe("/estate/reports/backups");
    expect(within(table).queryByRole("link", { name: "Documented" })).toBeNull();
  });

  it("draws each cell as an icon-only link with the label in its name and tooltip", () => {
    renderMatrix();
    const table = screen.getByRole("table", { name: "Service coverage" });
    const gap = within(table).getByRole("link", {
      name: "Log-capped: Uncapped (Logs grow without a cap: worker.)",
    });
    expect(gap.getAttribute("href")).toBe("/estate/services/shop/logs");
    expect(gap.getAttribute("title")).toBe(
      "Log-capped: Uncapped (Logs grow without a cap: worker.)",
    );
    expect(gap.querySelector('[data-state="gap"]')).not.toBeNull();
    const na = within(table).getAllByRole("link", {
      name: /Backed up: Not applicable \(stateless\)/,
    });
    expect(na).toHaveLength(1);
    expect(na[0]?.querySelector('[data-state="not-applicable"]')).not.toBeNull();
  });

  it("shows Needs you as text, a count linking to the Inbox", () => {
    renderMatrix();
    const table = screen.getByRole("table", { name: "Service coverage" });
    const two = within(table).getByRole("link", { name: "Needs you: 2 need you" });
    expect(two.textContent).toBe("2");
    expect(two.getAttribute("href")).toBe("/inbox");
    expect(within(table).getByRole("link", { name: "Needs you: Nothing" }).textContent).toBe("0");
  });

  it("omits a column whose source is absent", () => {
    const columns = COVERAGE.columns.filter((c) => c !== "monitored" && c !== "needs-you");
    renderMatrix({
      ...COVERAGE,
      columns,
      rows: COVERAGE.rows.map((r) => ({
        ...r,
        cells: r.cells.filter((c) => c.column !== "monitored" && c.column !== "needs-you"),
      })),
    });
    const table = screen.getByRole("table", { name: "Service coverage" });
    expect(within(table).queryByRole("columnheader", { name: "Monitored" })).toBeNull();
    expect(within(table).getAllByRole("columnheader")).toHaveLength(6);
  });

  it("leaves an empty slot where a service has no cell for a kept column", () => {
    const row = {
      ...COVERAGE.rows[0],
      cells: COVERAGE.rows[0]?.cells.filter((c) => c.column !== "log-capped") ?? [],
    };
    renderMatrix({ ...COVERAGE, rows: [row as never] });
    const table = screen.getByRole("table", { name: "Service coverage" });
    const cells = within(table).getAllByRole("cell");
    expect(cells.at(-1)?.textContent).toBe("");
  });

  it("is the gaps list under 700 px: each service with its gaps as labelled pills, or covered", () => {
    renderMatrix();
    const list = screen.getByRole("list", { name: "Coverage gaps" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const shop = items[0] as HTMLElement;
    expect(within(shop).getByRole("link", { name: "The shop" })).toBeTruthy();
    const pill = shop.querySelector('[data-slot="status-badge"][data-state="gap"]');
    expect(pill?.textContent).toBe("gap: Log-capped");
    expect(shop.textContent).toContain("Log-capped");
    expect(
      within(shop)
        .getByRole("link", { name: /Log-capped/ })
        .getAttribute("title"),
    ).toBe("Log-capped: Uncapped (Logs grow without a cap: worker.)");
    const proxy = items[1] as HTMLElement;
    expect(proxy.textContent).toContain("covered");
    expect(proxy.querySelector('[data-state="gap"]')).toBeNull();
  });

  it("hides one rendering at each width through the nav breakpoint", () => {
    renderMatrix();
    expect(
      screen.getByRole("table", { name: "Service coverage" }).closest("[data-view]")?.className,
    ).toContain("nav:block");
    expect(
      screen.getByRole("list", { name: "Coverage gaps" }).closest("[data-view]")?.className,
    ).toContain("nav:hidden");
  });

  it("names where each source was read", () => {
    renderMatrix();
    expect(screen.getByText(/demo/)).toBeTruthy();
  });
});
