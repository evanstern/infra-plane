// Spec 046 T011: the Coverage family and the coverage cell (additions 1.2, 4.5).
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { CoverageCell } from "../src/components/ds/coverage-cell";
import { findState, STATES } from "../src/lib/states";

describe("Coverage family", () => {
  it("has covered, gap and not-applicable on three rungs, with the proposed icons", () => {
    const rows = STATES.filter((s) => s.family === "Coverage").map((s) => [
      s.state,
      s.label,
      s.icon,
      s.hue,
      s.rung,
    ]);
    expect(rows).toEqual([
      ["covered", "covered", "CircleCheck:ring", "ok", "mid"],
      ["gap", "gap", "SquareX", "action", "solid"],
      ["not-applicable", "not applicable", "CircleMinus", "neutral", "pale"],
    ]);
    expect(findState("Coverage", "gap")?.hue).toBe("action");
  });
});

function cell(over: Partial<React.ComponentProps<typeof CoverageCell>> = {}) {
  return render(
    <MemoryRouter>
      <CoverageCell
        column="Backed up"
        family="Backup flag"
        state="no-backup"
        label="no backup"
        href="/estate/services/shop/backups"
        reason={null}
        {...over}
      />
    </MemoryRouter>,
  );
}

describe("CoverageCell", () => {
  it("is one link whose accessible name holds the column and the label, with a tooltip", () => {
    const { container } = cell();
    const link = screen.getByRole("link", { name: "Backed up: no backup" });
    expect(link.getAttribute("href")).toBe("/estate/services/shop/backups");
    expect(link.getAttribute("title")).toBe("Backed up: no backup");
    const pill = container.querySelector("[data-slot=coverage-pill]");
    expect(pill?.getAttribute("data-family")).toBe("Backup flag");
    expect(pill?.getAttribute("data-state")).toBe("no-backup");
    expect(pill?.querySelector("svg")).not.toBeNull();
    // Icon only: the label is not drawn as text.
    expect(pill?.textContent).toBe("");
  });

  it("puts the reason in the tooltip and the name", () => {
    cell({
      column: "Restore-tested",
      family: "coverage",
      state: "not-applicable",
      label: "not applicable",
      reason: "backups not needed: stateless",
    });
    const link = screen.getByRole("link", {
      name: "Restore-tested: not applicable (backups not needed: stateless)",
    });
    expect(link.getAttribute("title")).toBe(
      "Restore-tested: not applicable (backups not needed: stateless)",
    );
  });

  it("accepts the wire family names", () => {
    const { container } = cell({ family: "coverage", state: "gap", label: "gap" });
    expect(container.querySelector("[data-slot=coverage-pill]")?.getAttribute("data-family")).toBe(
      "Coverage",
    );
  });

  it("outlines a highlighted cell", () => {
    cell({ highlight: true });
    expect(screen.getByRole("link").getAttribute("data-highlight")).toBe("true");
  });
});
