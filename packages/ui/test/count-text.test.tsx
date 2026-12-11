import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CountText } from "../src/components/ds/count-text";

const describeInbox = (n: number) => `${n} items need you`;

describe("CountText", () => {
  it("shows the label and the number as text", () => {
    const { container } = render(<CountText label="Inbox" count={8} describe={describeInbox} />);
    expect(container.querySelector("[data-slot=count-visible]")?.textContent).toBe("Inbox 8");
  });

  it("has an accessible phrase with the label and what is counted", () => {
    render(<CountText label="Inbox" count={8} describe={describeInbox} />);
    expect(screen.getByText("Inbox, 8 items need you").className).toContain("sr-only");
  });

  it("sets the number in the muted ink with tabular numerals", () => {
    const { container } = render(<CountText label="Inbox" count={8} describe={describeInbox} />);
    const num = container.querySelector("[data-slot=count-visible] > span");
    expect(num?.textContent).toBe("8");
    expect(num?.className).toContain("text-[var(--fg-muted)]");
    expect(num?.className).toContain("tabular-nums");
  });

  it("still shows a zero", () => {
    const { container } = render(<CountText label="Agents" count={0} describe={describeInbox} />);
    expect(container.querySelector("[data-slot=count-visible]")?.textContent).toBe("Agents 0");
    expect(screen.getByText("Agents, 0 items need you")).toBeTruthy();
  });

  it("works inside a link, which takes its name from the count", () => {
    render(
      <a href="/inbox">
        <CountText label="Inbox" count={8} describe={describeInbox} />
      </a>,
    );
    expect(screen.getByRole("link", { name: "Inbox, 8 items need you" })).toBeTruthy();
  });
});
