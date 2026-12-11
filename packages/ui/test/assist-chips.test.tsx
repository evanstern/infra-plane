import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ContextChip } from "../src/components/ds/context-chip";
import { EFFECT_MARKS, EffectMark } from "../src/components/ds/effect-mark";
import { SuggestionChip } from "../src/components/ds/suggestion-chip";
import { ViewActionLine } from "../src/components/ds/view-action-line";

describe("EffectMark", () => {
  it("shows the words of ui, record and change", () => {
    const { container } = render(
      <>
        <EffectMark effect="ui" />
        <EffectMark effect="record" />
        <EffectMark effect="change" />
      </>,
    );
    const marks = [...container.querySelectorAll("[data-slot=effect-mark]")];
    expect(marks.map((m) => m.getAttribute("data-effect"))).toEqual(["ui", "record", "change"]);
    expect(marks[0]?.textContent).toContain("this view");
    expect(marks[1]?.textContent).toContain("asks first");
    expect(marks[2]?.textContent).toContain("makes a plan");
  });
  it("draws nothing visible for read, only a hidden word", () => {
    const { container } = render(<EffectMark effect="read" />);
    expect(container.querySelector("[data-slot=effect-mark]")).toBeNull();
    expect(container.querySelector(".sr-only")?.textContent).toBe(EFFECT_MARKS.read.spoken);
  });
  it("is neutral: the chip pair, no state hue", () => {
    const { container } = render(<EffectMark effect="change" />);
    const cls = container.querySelector("[data-slot=effect-mark]")?.className ?? "";
    expect(cls).toContain("bg-bg-chip");
    expect(cls).toContain("text-fg-muted");
    expect(cls).not.toMatch(/warn|danger|ok/);
  });
});

describe("SuggestionChip", () => {
  it("hands its text to onPick and carries its mark", async () => {
    const onPick = vi.fn();
    render(<SuggestionChip text="Only show one VM" effect="ui" onPick={onPick} />);
    const b = screen.getByRole("button");
    expect(b.textContent).toContain("this view");
    await userEvent.click(b);
    expect(onPick).toHaveBeenCalledWith("Only show one VM");
  });
  it("is one non-wrapping line as a pill", () => {
    render(<SuggestionChip text="x" onPick={() => {}} pill />);
    expect(screen.getByRole("button").className).toContain("whitespace-nowrap");
  });
});

describe("ContextChip", () => {
  it("names its remove button after the label", async () => {
    const onRemove = vi.fn();
    render(<ContextChip label="item: Disk pressure" onRemove={onRemove} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Remove item: Disk pressure from the context" }),
    );
    expect(onRemove).toHaveBeenCalled();
  });
  it("the fallback chip is dashed and sends the view again", async () => {
    const onRestore = vi.fn();
    const { container } = render(
      <ContextChip fallback label="whole realm, not this view" onRestore={onRestore} />,
    );
    expect(container.querySelector("[data-fallback]")?.className).toContain("border-dashed");
    await userEvent.click(
      screen.getByRole("button", { name: "Send this view with the question again" }),
    );
    expect(onRestore).toHaveBeenCalled();
  });
});

describe("ViewActionLine", () => {
  it("says what happened and offers Undo while it holds", async () => {
    const onUndo = vi.fn();
    render(<ViewActionLine text="Filtered the Timeline to vm:101." onUndo={onUndo} />);
    expect(screen.getByText(/Filtered the Timeline/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalled();
  });
  it("offers no Undo once undone or refused", () => {
    const { rerender } = render(<ViewActionLine text="x" state="undone" onUndo={() => {}} />);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByText(/Undone\./)).toBeTruthy();
    rerender(<ViewActionLine text="Not applied." state="refused" onUndo={() => {}} />);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});
