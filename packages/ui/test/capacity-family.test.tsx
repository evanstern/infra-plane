import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "../src/components/ds/status-badge";
import { checkStateRules, type RuleState } from "../src/lib/state-rules.mjs";
import { findState, STATES } from "../src/lib/states";
import pairs from "../src/styles/contrast-pairs.json";

describe("Capacity family (spec 060)", () => {
  it("declares ok, filling, full and unknown", () => {
    const rows = STATES.filter((s) => s.family === "Capacity").map((s) => [
      s.state,
      s.icon,
      s.hue,
      s.rung,
    ]);
    expect(rows).toEqual([
      ["ok", "Circle:filled", "ok", "mid"],
      ["filling", "TrendingUp", "info", "mid"],
      ["full", "HardDrive", "warn", "solid"],
      ["unknown", "CircleHelp", "unknown", "pale"],
    ]);
  });

  it("draws unknown dashed, like every other unknown", () => {
    expect(findState("Capacity", "unknown")?.dashed).toBe(true);
  });

  it("passes the state-table rules with the family added", () => {
    expect(checkStateRules(STATES as readonly RuleState[], pairs)).toEqual([]);
  });

  it("is shown in the Inbox view set, where filling and full appear", () => {
    const inbox = pairs.viewSets?.find((v) => v.name === "Inbox");
    expect(inbox?.families).toContain("Capacity");
  });

  it("draws every state as a pill with an icon and its label", () => {
    for (const s of STATES.filter((x) => x.family === "Capacity")) {
      const { container, unmount } = render(<StatusBadge family="Capacity" state={s.state} />);
      expect(container.querySelector("svg")).not.toBeNull();
      expect(container.textContent).toContain(s.label);
      unmount();
    }
  });
});
