import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CitationChip, type CitationChipProps } from "../app/components/ds/citation-chip";

const base: CitationChipProps = {
  handle: "demo-runbook#1",
  state: "supported",
  snippet: "Restart demo-web with vm.reboot after a config change.",
  source: "runbooks/demo-web.md",
  version: "v14",
  updatedAt: "2026-12-08T09:00:00Z",
  href: "https://docs.example.internal/runbooks/demo-web",
  openDelay: 0,
  closeDelay: 0,
};

describe("CitationChip", () => {
  it.each([
    ["supported", "mid"],
    ["unsupported", "solid"],
    ["checking", "pale"],
    ["stale", "pale"],
  ] as const)("renders the %s state on the %s rung with its icon", (state, rung) => {
    const { container } = render(<CitationChip {...base} state={state} />);
    const chip = container.querySelector("[data-slot=citation-chip]");
    expect(chip?.getAttribute("data-state")).toBe(state);
    expect(chip?.getAttribute("data-rung")).toBe(rung);
    expect(chip?.querySelector("svg")).not.toBeNull();
    expect(chip?.textContent).toContain("demo-runbook#1");
    expect(screen.getByText(state, { selector: ".sr-only" })).toBeTruthy();
  });

  it("opens the hover card on hover", async () => {
    render(<CitationChip {...base} />);
    expect(screen.queryByText(base.snippet)).toBeNull();
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(screen.getByText("runbooks/demo-web.md")).toBeTruthy();
    expect(screen.getByText("v14")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open original/ }).getAttribute("href")).toBe(
      base.href,
    );
  });

  it("opens the hover card on keyboard focus", async () => {
    render(<CitationChip {...base} />);
    await userEvent.tab();
    expect(document.activeElement?.getAttribute("data-slot")).toBe("citation-chip");
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
  });

  it("shows a stale badge in the card when the source changed", async () => {
    render(<CitationChip {...base} state="stale" />);
    await userEvent.tab();
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(document.querySelector("[data-slot=status-badge][data-state=stale]")).not.toBeNull();
  });

  it("shows no stale badge for a supported citation", async () => {
    render(<CitationChip {...base} />);
    await userEvent.tab();
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(document.querySelector("[data-slot=status-badge][data-state=stale]")).toBeNull();
  });
});
