import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StatusBadge } from "../src/components/ds/status-badge";
import { STATES } from "../src/lib/states";

describe("StatusBadge", () => {
  it.each(STATES.map((s) => [s.family, s.state, s] as const))(
    "%s %s shows its icon, its label and its rung",
    (family, state, entry) => {
      const { container } = render(<StatusBadge family={family} state={state} />);
      const badge = container.querySelector("[data-slot=status-badge]");
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toBe(entry.label);
      expect(badge?.getAttribute("data-rung")).toBe(entry.rung);
      expect(badge?.getAttribute("data-hue")).toBe(entry.hue);
      expect(badge?.querySelector("svg")).not.toBeNull();
    },
  );

  it("has the Drift family of spec 056, each state with an icon and a label", () => {
    const drift = STATES.filter((s) => s.family === "Drift");
    expect(drift.map((s) => s.state)).toEqual(["in-sync", "drifted", "missing", "unknown"]);
    expect(drift.map((s) => s.label)).toEqual(["in sync", "drifted", "missing", "unknown"]);
    expect(new Set(drift.map((s) => s.icon)).size).toBe(4);
    expect(drift.find((s) => s.state === "unknown")?.dashed).toBe(true);
  });

  it("has the Secret family of spec 057, worst first, each state with an icon and a label", () => {
    const secret = STATES.filter((s) => s.family === "Secret");
    expect(secret.map((s) => s.state)).toEqual([
      "overdue",
      "due",
      "unmanaged",
      "unknown",
      "no-rule",
      "fresh",
    ]);
    expect(secret.find((s) => s.state === "no-rule")?.label).toBe("no rule");
    expect(new Set(secret.map((s) => s.icon)).size).toBe(6);
    expect(secret.find((s) => s.state === "unknown")?.dashed).toBe(true);
  });

  it("has the Network family of spec 074, each state with its own icon and a label", () => {
    const network = STATES.filter((s) => s.family === "Network");
    expect(network.map((s) => s.state)).toEqual([
      "in-sync",
      "changed",
      "missing",
      "extra",
      "unresolved",
      "conflict",
      "unmanaged",
      "unknown",
    ]);
    expect(network[0]?.label).toBe("in sync");
    expect(new Set(network.map((s) => s.icon)).size).toBe(8);
    expect(network.find((s) => s.state === "unknown")?.dashed).toBe(true);
  });

  it("has the Engine and Capability families of spec 082", () => {
    const engine = STATES.filter((s) => s.family === "Engine");
    expect(engine.map((s) => s.state)).toEqual([
      "reachable",
      "slow",
      "unreachable",
      "not-searched",
    ]);
    expect(engine.find((s) => s.state === "not-searched")?.label).toBe("not searched yet");
    expect(new Set(engine.map((s) => s.icon)).size).toBe(4);
    const capability = STATES.filter((s) => s.family === "Capability");
    expect(capability.map((s) => s.state)).toEqual([
      "reported",
      "in-part",
      "not-reported",
      "unknown",
    ]);
    expect(capability.find((s) => s.state === "in-part")?.label).toBe("in part");
    expect(new Set(capability.map((s) => s.icon)).size).toBe(4);
  });

  it("has the Incident family of spec 066: open, acknowledged and resolved", () => {
    const incident = STATES.filter((s) => s.family === "Incident");
    expect(incident.map((s) => [s.state, s.icon, s.hue, s.rung])).toEqual([
      ["open", "Siren", "action", "solid"],
      ["acknowledged", "UserCheck", "info", "mid"],
      ["resolved", "CircleCheck:ring", "neutral", "pale"],
    ]);
  });

  it("draws unknown states with a dashed outline", () => {
    const { container } = render(<StatusBadge family="VM" state="unknown" />);
    expect(container.querySelector("[data-slot=status-badge]")?.className).toContain(
      "border-dashed",
    );
  });

  it("renders an unknown value as a neutral badge with the raw label and warns in development", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = render(<StatusBadge family="VM" state="hibernating-xyz" />);
    const badge = container.querySelector("[data-slot=status-badge]");
    expect(badge?.textContent).toBe("hibernating-xyz");
    expect(badge?.getAttribute("data-hue")).toBe("neutral");
    expect(badge?.getAttribute("data-rung")).toBe("pale");
    expect(badge?.querySelector("svg")).not.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("never renders a blank badge for an empty value", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = render(<StatusBadge family="Plan" state="" />);
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("unknown");
  });

  it("renders the detail after the label", () => {
    const { container } = render(<StatusBadge family="VM lock" state="locked" detail="backup" />);
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("locked: backup");
  });

  it("renders an unseen lock value without a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = render(
      <StatusBadge family="VM lock" state="locked" detail="snapshot-delete" />,
    );
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe(
      "locked: snapshot-delete",
    );
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("renders the label alone for an empty detail", () => {
    const { container } = render(<StatusBadge family="VM lock" state="locked" detail="  " />);
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("locked");
  });

  it("accepts an accessible name", () => {
    render(<StatusBadge family="Plan" state="pending" aria-label="Plan status: pending" />);
    expect(screen.getByLabelText("Plan status: pending")).toBeTruthy();
  });

  it("carries the stale marker and the last-confirmed time when stale", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    render(
      <StatusBadge
        family="VM"
        state="running"
        stale={{ confirmedAt: "2026-12-09T11:55:00Z", nowMs: now }}
      />,
    );
    const badge = document.querySelector("[data-slot=status-badge]");
    expect(badge?.getAttribute("data-stale")).toBe("true");
    expect(badge?.className).toContain("border-dashed");
    expect(screen.getByLabelText("last confirmed 5m ago")).toBeTruthy();
  });

  it("prefixes a count when given one", () => {
    const { container } = render(<StatusBadge family="Citation" state="supported" count={4} />);
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("4 supported");
  });
});
