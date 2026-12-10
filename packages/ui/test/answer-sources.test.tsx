import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AnswerSources } from "../src/components/ds/answer-sources";

describe("AnswerSources", () => {
  it("names the cited sources on one line", () => {
    render(<AnswerSources sources={["Event log", "backups.md"]} counts={{ supported: 2 }} />);
    expect(screen.getByText("Event log, backups.md")).toBeTruthy();
  });

  it("counts citations by state, each pill with its icon and label, in a fixed order", () => {
    const { container } = render(
      <AnswerSources
        sources={["a"]}
        counts={{ "not-verified": 1, checking: 2, supported: 4, unsupported: 1, stale: 3 }}
      />,
    );
    const pills = [...container.querySelectorAll("[data-slot=status-badge]")];
    expect(pills.map((p) => p.textContent)).toEqual([
      "4 supported",
      "1 unsupported",
      "2 checking",
      "3 stale",
      "1 not verified",
    ]);
    for (const p of pills) expect(p.querySelector("svg")).not.toBeNull();
  });

  it("hides a state whose count is zero or absent", () => {
    const { container } = render(
      <AnswerSources sources={["a"]} counts={{ supported: 2, unsupported: 0 }} />,
    );
    expect(container.querySelectorAll("[data-slot=status-badge]")).toHaveLength(1);
    expect(screen.queryByText(/unsupported/)).toBeNull();
  });

  it("follows the counts as verdicts settle", () => {
    const { container, rerender } = render(
      <AnswerSources sources={["a"]} counts={{ checking: 2 }} />,
    );
    expect(container.textContent).toContain("2 checking");
    rerender(<AnswerSources sources={["a"]} counts={{ checking: 1, supported: 1 }} />);
    expect(container.textContent).toContain("1 checking");
    expect(container.textContent).toContain("1 supported");
    rerender(<AnswerSources sources={["a"]} counts={{ supported: 2 }} />);
    expect(container.textContent).not.toContain("checking");
  });

  it("shows nothing for an answer with no citations", () => {
    const { container } = render(<AnswerSources sources={[]} counts={{}} />);
    expect(container.firstChild).toBeNull();
  });
});
