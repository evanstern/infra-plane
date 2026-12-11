import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DiffView, type DiffHunk } from "../src/components/ds/diff-view";

const hunks: DiffHunk[] = [
  {
    header: "@@ -1,4 +1,4 @@",
    lines: [
      { kind: "context", text: "zone example.internal {" },
      { kind: "removed", text: "  ttl 300" },
      { kind: "added", text: "  ttl 60" },
      { kind: "context", text: "}" },
    ],
  },
];

describe("DiffView", () => {
  it("shows the file name line and each hunk header", () => {
    render(<DiffView file="dns/example.internal.conf" hunks={hunks} />);
    expect(screen.getByText("dns/example.internal.conf")).toBeTruthy();
    expect(screen.getByText("@@ -1,4 +1,4 @@")).toBeTruthy();
  });

  it("marks a removed line with a minus gutter, strike-through and a hidden word", () => {
    const { container } = render(<DiffView file="f" hunks={hunks} />);
    const row = container.querySelector("[data-kind=removed]");
    expect(row).not.toBeNull();
    expect(row?.querySelector("[data-slot=diff-gutter]")?.textContent).toBe("−");
    expect(row?.querySelector("[data-slot=diff-gutter]")?.getAttribute("aria-hidden")).toBe("true");
    expect(row?.querySelector(".sr-only")?.textContent).toBe("removed: ");
    const text = row?.querySelector("[data-slot=diff-text]");
    expect(text?.className).toContain("line-through");
    expect(text?.textContent).toContain("ttl 300");
  });

  it("marks an added line with a plus gutter and a hidden word", () => {
    const { container } = render(<DiffView file="f" hunks={hunks} />);
    const row = container.querySelector("[data-kind=added]");
    expect(row?.querySelector("[data-slot=diff-gutter]")?.textContent).toBe("+");
    expect(row?.querySelector(".sr-only")?.textContent).toBe("added: ");
    expect(row?.querySelector("[data-slot=diff-text]")?.className).not.toContain("line-through");
  });

  it("leaves a context line's gutter blank and says nothing extra", () => {
    const { container } = render(<DiffView file="f" hunks={hunks} />);
    const row = container.querySelector("[data-kind=context]");
    expect(row?.querySelector("[data-slot=diff-gutter]")?.textContent?.trim()).toBe("");
    expect(row?.querySelector(".sr-only")).toBeNull();
  });

  it("shows 'No changes' when there are no hunks", () => {
    render(<DiffView file="f" hunks={[]} />);
    expect(screen.getByText("No changes")).toBeTruthy();
    expect(screen.getByText("f")).toBeTruthy();
  });

  it("scrolls long lines horizontally", () => {
    const { container } = render(<DiffView file="f" hunks={hunks} />);
    expect(container.querySelector(".overflow-x-auto")).not.toBeNull();
  });

  it("uses no red or amber token", () => {
    const src = readFileSync(
      new URL("../src/components/ds/diff-view.tsx", import.meta.url).pathname,
      "utf8",
    );
    expect(src).not.toMatch(/danger/i);
    expect(src).not.toMatch(/warn/i);
  });
});
