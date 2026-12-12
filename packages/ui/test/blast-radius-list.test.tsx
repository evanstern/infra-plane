import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BlastRadiusList } from "../src/components/ds/blast-radius-list";
import { blastRadiusIncomplete, blastRadiusNone, blastRadiusSix } from "../src/lib/fixtures";

describe("BlastRadiusList", () => {
  it("shows the count, then a row per entity with its relation and sentence", () => {
    render(<BlastRadiusList radius={blastRadiusSix} />);
    expect(screen.getByRole("heading", { name: "Blast radius: 6" })).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows.length).toBe(7); // six entities and the untouched row
    expect(within(rows[0] as HTMLElement).getByText("demo-docker-01")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("runs on")).toBeTruthy();
    expect(within(rows[5] as HTMLElement).getByText(/routes to Shop; loses it/)).toBeTruthy();
    expect(within(rows[5] as HTMLElement).getByText("depends on")).toBeTruthy();
    expect(
      within(rows[6] as HTMLElement).getByText("4 other entities are not touched."),
    ).toBeTruthy();
  });

  it("collapses after the given count and expands with Show all", async () => {
    render(<BlastRadiusList radius={blastRadiusSix} collapseAfter={5} />);
    expect(screen.queryByText("Proxy")).toBeNull();
    const button = screen.getByRole("button", { name: "Show all 6" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(button);
    expect(screen.getByText("Proxy")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("does not collapse when the list fits", () => {
    render(<BlastRadiusList radius={blastRadiusSix} collapseAfter={6} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says No downtime expected for an action that touches nothing", () => {
    render(<BlastRadiusList radius={blastRadiusNone} />);
    expect(screen.getByRole("heading", { name: "Blast radius: 0" })).toBeTruthy();
    expect(screen.getByText("No downtime expected")).toBeTruthy();
  });

  it("names the source that was missing and does not claim completeness", () => {
    render(<BlastRadiusList radius={blastRadiusIncomplete} />);
    expect(screen.getByText(/Runtime host demo-docker-01 unreachable/)).toBeTruthy();
    expect(screen.getByText(/may be incomplete/i)).toBeTruthy();
  });

  it("says when the list stopped at the cap", () => {
    render(<BlastRadiusList radius={{ ...blastRadiusSix, truncated: true }} />);
    expect(screen.getByText(/stops at 200/i)).toBeTruthy();
  });
});
