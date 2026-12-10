import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StaleMarker } from "../src/components/ds/stale-marker";

describe("StaleMarker", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");

  it("says when the data was last confirmed", () => {
    render(<StaleMarker confirmedAt="2026-12-09T11:30:00Z" nowMs={now} />);
    expect(screen.getByText("last confirmed 30m ago")).toBeTruthy();
  });

  it("says never when the data was never confirmed", () => {
    render(<StaleMarker confirmedAt={null} nowMs={now} />);
    expect(screen.getByText("last confirmed never")).toBeTruthy();
  });

  it("can render the icon only, keeping the time in the accessible name", () => {
    render(<StaleMarker confirmedAt="2026-12-09T11:55:00Z" nowMs={now} compact />);
    expect(screen.getByLabelText("last confirmed 5m ago")).toBeTruthy();
  });
});
