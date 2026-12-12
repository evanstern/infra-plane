import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "../src/components/ds/status-badge";
import { checkStateRules, type RuleState } from "../src/lib/state-rules.mjs";
import { STATES } from "../src/lib/states";
import pairs from "../src/styles/contrast-pairs.json";

describe("Expiry family (spec 065, additions-proposal 1.2)", () => {
  it("declares valid, expiring and expired", () => {
    const rows = STATES.filter((s) => s.family === "Expiry").map((s) => [
      s.state,
      s.icon,
      s.hue,
      s.rung,
    ]);
    expect(rows).toEqual([
      ["valid", "Circle:filled", "ok", "mid"],
      ["expiring", "Hourglass", "action", "solid"],
      ["expired", "CircleX:filled", "danger", "solid"],
    ]);
  });

  it("passes the state-table rules with the family added", () => {
    expect(checkStateRules(STATES as readonly RuleState[], pairs)).toEqual([]);
  });

  it("is in the Inbox and matrix view sets", () => {
    for (const name of ["Inbox", "Coverage matrix"]) {
      expect(pairs.viewSets?.find((v) => v.name === name)?.families).toContain("Expiry");
    }
  });

  it("draws every state as a pill with an icon and its label", () => {
    for (const s of STATES.filter((x) => x.family === "Expiry")) {
      const { container, unmount } = render(<StatusBadge family="Expiry" state={s.state} />);
      expect(container.querySelector("svg")).not.toBeNull();
      expect(container.textContent).toContain(s.label);
      expect(
        container.querySelector(`[data-family="Expiry"][data-state="${s.state}"]`),
      ).not.toBeNull();
      unmount();
    }
  });
});
