import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EFFECT_MARKS, type Effect, EffectMark } from "../src/components/ds/effect-mark";

const EFFECTS: Effect[] = ["read", "ui", "record", "change", "run"];

describe("EffectMark", () => {
  it.each(EFFECTS)("keeps the spoken label for %s in the accessibility tree", (effect) => {
    const { container } = render(<EffectMark effect={effect} />);
    const spoken = EFFECT_MARKS[effect].spoken;
    const hidden = container.querySelector(".sr-only");
    expect(hidden?.textContent).toContain(spoken);
    // Visually hidden, not removed from the tree.
    expect(hidden?.getAttribute("aria-hidden")).toBeNull();
  });

  it("shows no visible mark for read, only the hidden word", () => {
    const { container } = render(<EffectMark effect="read" />);
    expect(container.querySelector("[data-slot=effect-mark]")).toBeNull();
    expect(container.textContent).toBe("read");
  });
});
