// Spec 085: the Health tab (strip with a text equivalent, rows, metrics note), the unreachable
// banner with Test the connection, capabilities read as unknown while unreachable, and the flag.
import type { EngineDetail, EngineHealth, EngineSummary } from "@infra-plane/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineHealthView } from "../app/components/engines/engine-health";
import { EngineOverview } from "../app/components/engines/engine-overview";
import { stripText } from "../app/lib/engines";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOW = Date.parse("2026-12-12T12:10:00Z");
const cells = (states: ("answered" | "slow" | "failed" | "no-calls")[]) =>
  states.map((state, i) => ({
    start: new Date(Date.parse("2026-12-11T12:30:00Z") + i * 1_800_000).toISOString(),
    state,
    searches: state === "no-calls" ? 0 : 2,
    failures: state === "failed" ? 2 : 0,
  }));

const health = (over: Partial<EngineHealth> = {}): EngineHealth => ({
  engine: "notes",
  state: "reachable",
  windowStart: "2026-12-11T12:30:00.000Z",
  windowEnd: "2026-12-12T12:30:00.000Z",
  countingFrom: null,
  cells: cells([
    ...Array<"answered">(44).fill("answered"),
    "slow",
    "failed",
    "no-calls",
    "answered",
  ]),
  slowLimitMs: 2000,
  rows: [
    {
      op: "search",
      newest: { outcome: "ok", at: "2026-12-12T12:05:00.000Z" },
      calls: 40,
      failures: 2,
    },
    { op: "fetch", newest: null, calls: 0, failures: 0 },
  ],
  unreachable: null,
  ...over,
});

describe("the Health tab", () => {
  it("draws 48 cells and a text equivalent that lists the half-hours not answered", () => {
    const { container } = render(<EngineHealthView data={health()} nowMs={NOW} />);
    expect(container.querySelectorAll("[data-slot=strip-cell]")).toHaveLength(48);
    const text = container.querySelector("[data-slot=strip-text]") as HTMLElement;
    expect(text.textContent).toContain(
      "Of the last 48 half-hours: 45 answered, 1 slow, 1 failed, 1 with no calls.",
    );
    expect(within(text).getByText("Half-hours that were not answered (3)")).toBeTruthy();
    expect(text.querySelectorAll("li")).toHaveLength(3);
    expect(container.querySelector("[data-slot=counting-from]")).toBeNull();
  });

  it("says from when it counts when the ring is shorter than 24 hours", () => {
    const { container } = render(
      <EngineHealthView data={health({ countingFrom: "2026-12-12T03:00:00.000Z" })} nowMs={NOW} />,
    );
    expect(container.querySelector("[data-slot=counting-from]")?.textContent).toMatch(
      /last 500 calls, so this strip counts from/,
    );
  });

  it("has one row per call type with an Engine pill, and the metrics note", () => {
    const { container } = render(<EngineHealthView data={health()} nowMs={NOW} />);
    const rows = container.querySelectorAll("[data-slot=call-row]");
    expect([...rows].map((r) => r.getAttribute("data-op"))).toEqual(["search", "fetch"]);
    expect(within(rows[1] as HTMLElement).getByText("no call recorded")).toBeTruthy();
    expect(screen.getByText(/does not report metrics/)).toBeTruthy();
  });

  it("builds the summary from the cells alone", () => {
    const t = stripText(health({ cells: cells(Array(48).fill("no-calls")) }));
    expect(t.summary).toContain("48 with no calls");
  });
});

const notes: EngineSummary = {
  name: "notes",
  adapter: "source-mcp",
  personal: false,
  kind: "document",
  state: "unreachable",
  lastSearch: { outcome: "failed", at: "2026-12-12T12:00:00.000Z", ms: 10 },
  versions: "exact",
  citations: { count: 0, answersCiting: 0, answers: 0 },
  needsYou: 1,
};
const detail = (): EngineDetail => ({
  engine: notes,
  capabilities: [
    { id: "search", state: "reported", sentence: "Searched." },
    { id: "versions", state: "in-part", sentence: "Lags." },
  ],
  latency: { medianMs: null, p95Ms: null, searches: 0 },
  lastAnsweredAt: "2026-12-12T09:00:00.000Z",
  runsOn: null,
  unreachable: {
    since: "2026-12-12T11:00:00.000Z",
    failuresInRow: 5,
    error: "unreachable",
    lastAnsweredAt: "2026-12-12T09:00:00.000Z",
  },
});

const renderOverview = (d: EngineDetail) =>
  render(
    <RouterProvider
      router={createMemoryRouter([
        { id: "root", path: "/", element: <EngineOverview detail={d} /> },
      ])}
    />,
  );

describe("an unreachable engine's Overview", () => {
  it("shows the banner with the facts and no URL", () => {
    const { container } = renderOverview(detail());
    const banner = container.querySelector("[data-slot=unreachable-banner]") as HTMLElement;
    expect(banner.textContent).toContain("5 searches in a row");
    expect(banner.textContent).toContain("newest error code unreachable");
    expect(banner.textContent).toContain("Answers go on without it");
    expect(within(banner).getByRole("button", { name: "Test the connection" })).toBeTruthy();
    expect(
      within(banner).getByRole("link", { name: "Open the Inbox item" }).getAttribute("href"),
    ).toBe("/inbox/engine.unreachable%3Anotes");
    expect(container.textContent).not.toMatch(/https?:/);
  });

  it("reads each capability as unknown with the last known value", () => {
    const { container } = renderOverview(detail());
    const rows = container.querySelectorAll("[data-slot=capability-row]");
    expect([...rows].map((r) => r.querySelector("[data-slot=last-known]")?.textContent)).toEqual([
      "last known: reported",
      "last known: in-part",
    ]);
    expect(within(rows[0] as HTMLElement).getByText("unknown")).toBeTruthy();
  });

  it("runs the fixed test query and shows the outcome", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ hits: [], ms: 12, outcome: "failed", error: "unreachable" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderOverview(detail());
    fireEvent.click(screen.getByRole("button", { name: "Test the connection" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toMatch(/Failed after 12 ms/),
    );
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toContain("/api/engines/notes/search");
    expect(String(call[1].body)).toContain("infra-plane connection test");
    vi.unstubAllGlobals();
  });

  it("shows no banner and plain capability pills while reachable", () => {
    const d = detail();
    const { container } = renderOverview({
      ...d,
      engine: { ...notes, state: "reachable" },
      unreachable: null,
    });
    expect(container.querySelector("[data-slot=unreachable-banner]")).toBeNull();
    expect(container.querySelector("[data-slot=last-known]")).toBeNull();
  });
});
