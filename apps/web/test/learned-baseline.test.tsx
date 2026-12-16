// Spec 130 R7: the baseline chart of a learned detector, in Settings and in the Health report.
import type { DetectorBaselineView, NotificationSettingsView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LearnedBaseline } from "../app/components/learned-baseline";
import { NotificationsView } from "../app/components/settings/notifications-section";
import { baselineCaption, baselineChart } from "../app/lib/detector-baseline";
import { renderSection } from "./settings-harness";

const getDetectorBaseline = vi.fn();
vi.mock("../app/lib/detector-baseline", async (orig) => ({
  ...(await orig<typeof import("../app/lib/detector-baseline")>()),
  getDetectorBaseline: (...a: unknown[]) => getDetectorBaseline(...a),
}));

beforeEach(() => {
  getDetectorBaseline.mockReset();
});
afterEach(cleanup);

const hours = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    hour: new Date(Date.UTC(2026, 11, 11, i)).toISOString(),
    value: i % 5 === 0 ? null : 10 + i,
    baseline: 12 + i,
  }));

const view = (over: Partial<DetectorBaselineView> = {}): DetectorBaselineView => ({
  detector: "demo-learned-quiet",
  state: "up",
  reason: "Activity 100% of usual",
  source: "demo-history",
  signal: "cpu",
  unit: "%",
  timeZone: "UTC",
  params: {},
  collecting: null,
  byHourOfWeek: [],
  recent: hours(24),
  ...over,
});

describe("baseline chart", () => {
  it("draws the last 24 hours and the usual hour as two series, leaving unread hours out", () => {
    const chart = baselineChart(view());
    expect(chart?.series.map((s) => s.label)).toEqual(["Last 24 hours", "Usual for the hour"]);
    expect(chart?.series[0]?.points).toHaveLength(19);
    expect(chart?.series[1]?.points).toHaveLength(24);
    expect(chart?.unit).toBe("%");
    expect(chart?.lastValueText).toBe("33 %");
    expect(chart?.table.rows).toHaveLength(24);
  });

  it("has no chart before anything is known, and says how far collecting is", () => {
    const empty = view({
      recent: hours(24).map((h) => ({ ...h, value: null, baseline: null })),
      collecting: { haveDays: 3, needDays: 14 },
    });
    expect(baselineChart(empty)).toBeNull();
    expect(baselineCaption(empty)).toBe("History from demo-history. Collecting: 3 of 14 days.");
    expect(baselineCaption(view({ source: null }))).toBe("No history source serves this detector.");
  });
});

describe("LearnedBaseline", () => {
  it("shows the chart from the design system and where the history came from", async () => {
    getDetectorBaseline.mockResolvedValue(view());
    const { container } = render(<LearnedBaseline name="demo-learned-quiet" entity="vm:9002" />);
    const region = await screen.findByRole("region", { name: "Baseline of demo-learned-quiet" });
    expect(container.querySelector('[data-slot="chart-block"]')).not.toBeNull();
    expect(within(region).getByText(/History from demo-history\./)).toBeTruthy();
    expect(getDetectorBaseline).toHaveBeenCalledWith("demo-learned-quiet", "vm:9002");
  });

  it("says so when the baseline cannot be read", async () => {
    getDetectorBaseline.mockImplementation(async () => {
      throw new Error("Request failed (404)");
    });
    render(<LearnedBaseline name="demo-learned-quiet" entity="vm:9002" />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not read the baseline");
  });
});

describe("Settings detector row", () => {
  const settings: NotificationSettingsView = {
    notifiers: [],
    routes: [],
    senders: [],
    detectors: [
      {
        name: "demo-learned-quiet",
        kind: "learned",
        entity: "vm:9002",
        params: { signal: "cpu", weeks: 4, push: false },
        state: "up",
        since: null,
        reason: "Activity 100% of usual",
        historySource: "demo-history",
      },
      {
        name: "cron-sync",
        kind: "heartbeat",
        entity: null,
        params: { every: "1h" },
        state: "up",
        since: null,
        reason: "ok",
      },
    ],
    defaults: { groupWindow: "5m", staleAfter: "2h", repeatAfter: "4h", evaluateEvery: "60s" },
  };

  it("shows the serving source and the chart for a learned detector only", async () => {
    getDetectorBaseline.mockResolvedValue(view());
    await renderSection("notifications", <NotificationsView settings={settings} csrf="c" />, {
      wait: false,
    });
    const section = screen.getByTestId("notifications");
    // The row is one line; the serving source and the chart are in the detector's Details.
    expect(within(section).queryByRole("region", { name: /^Baseline of / })).toBeNull();
    const buttons = within(section).getAllByRole("button", { name: /^Details of detector / });
    const learned = buttons.find((b) =>
      /demo-learned-quiet/.test(b.getAttribute("aria-label") ?? ""),
    );
    await userEvent.click((learned ?? buttons[0]) as HTMLElement);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("demo-history")).toBeTruthy();
    await waitFor(() =>
      expect(dialog.getAllByRole("region", { name: /^Baseline of / })).toHaveLength(1),
    );
    expect(getDetectorBaseline).toHaveBeenCalledTimes(1);
  });
});
