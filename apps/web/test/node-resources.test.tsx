// Spec 106 T006: the node Resources tab: allocation, three charts (no disk throughput) with a
// timeframe switch, a hypervisor without history says so, and the tab registration.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NodeResources } from "../app/components/node-resources";
import { ENTITY_TABS, visibleTabs } from "../app/lib/entity-tabs";
import { formatBytes, formatUptime, type NodeResourcesData } from "../app/lib/node-resources";
import { metricCharts } from "../app/lib/vm-resources";

const getNodeMetrics = vi.fn();
vi.mock("../app/lib/node-resources", async (orig) => ({
  ...(await orig<typeof import("../app/lib/node-resources")>()),
  getNodeMetrics: (...a: unknown[]) => getNodeMetrics(...a),
}));

beforeEach(() => getNodeMetrics.mockReset());
afterEach(cleanup);

const point = (i: number) => ({
  at: new Date(Date.UTC(2026, 11, 12, 0, i * 30)).toISOString(),
  cpuPct: 15 + i,
  memPct: 40,
  diskReadBps: null,
  diskWriteBps: null,
  netInBps: 4096,
  netOutBps: 8192,
});
const series = (timeframe: "hour" | "day" | "week") => ({
  supported: true as const,
  node: "node-a",
  timeframe,
  points: [point(0), point(1), point(2)],
  readAt: "2026-12-12T03:00:00.000Z",
});
const data = (over: Partial<NodeResourcesData> = {}): NodeResourcesData => ({
  resources: {
    supported: true,
    node: "node-a",
    cores: 16,
    sockets: 2,
    memoryMiB: 65536,
    diskTotalBytes: 100 * 1024 ** 3,
    diskUsedBytes: 30 * 1024 ** 3,
    uptimeSec: 3 * 86_400 + 4 * 3600,
    readAt: "2026-12-12T03:00:00.000Z",
  },
  metrics: series("day"),
  error: null,
  ...over,
});

describe("tab registration", () => {
  it("is a node tab after Health, shown only when the loader reports it", () => {
    const ids = ENTITY_TABS.node.map((t) => t.id);
    expect(ids.indexOf("resources")).toBe(ids.indexOf("health") + 1);
    expect(ENTITY_TABS.node.find((t) => t.id === "resources")?.path).toBe("resources");
    expect(visibleTabs("node", ["overview", "changes"]).map((t) => t.id)).toEqual([
      "overview",
      "changes",
    ]);
    expect(visibleTabs("node", ["overview", "resources"]).map((t) => t.id)).toEqual([
      "overview",
      "resources",
    ]);
  });
});

describe("node resources helpers", () => {
  it("formats uptime and sizes", () => {
    expect(formatUptime(3 * 86_400 + 4 * 3600)).toBe("3 d 4 h");
    expect(formatUptime(5 * 3600 + 120)).toBe("5 h 2 min");
    expect(formatUptime(600)).toBe("10 min");
    expect(formatBytes(null)).toBe("-");
    expect(formatBytes(30 * 1024 ** 3)).toBe("30 GiB");
  });

  it("leaves the disk chart out for a node", () => {
    const m = series("day");
    expect(metricCharts(m).map((c) => c.id)).toEqual(["cpu", "memory", "disk", "network"]);
    expect(metricCharts(m, { disk: false }).map((c) => c.id)).toEqual(["cpu", "memory", "network"]);
  });
});

describe("NodeResources", () => {
  it("shows the allocation and three charts, and switches the timeframe", async () => {
    getNodeMetrics.mockResolvedValue(series("week"));
    render(<NodeResources node="node-a" data={data()} />);
    expect(screen.getByRole("heading", { name: "Allocation" })).toBeTruthy();
    expect(screen.getByText("16 (2 sockets)")).toBeTruthy();
    expect(screen.getByText("64 GiB")).toBeTruthy();
    expect(screen.getByText("30 GiB used of 100 GiB")).toBeTruthy();
    expect(screen.getByText("3 d 4 h")).toBeTruthy();
    for (const name of ["CPU use", "Memory use", "Network throughput"]) {
      expect(screen.getByRole("heading", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("heading", { name: "Disk throughput" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Last week" }));
    await waitFor(() => expect(getNodeMetrics).toHaveBeenCalledWith("node-a", "week"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Last week" }).getAttribute("aria-pressed")).toBe(
        "true",
      ),
    );
  });

  it("says so when the hypervisor reports no node history", () => {
    const reason = "the hypervisor adapter does not report node resources or history";
    render(
      <NodeResources
        node="node-a"
        data={data({
          resources: { supported: false, reason },
          metrics: { supported: false, reason },
        })}
      />,
    );
    expect(screen.getByText(/Allocation is not available/)).toBeTruthy();
    expect(screen.getByText(/History is not available from this hypervisor/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "CPU use" })).toBeNull();
  });

  it("states a failed read", () => {
    render(<NodeResources node="node-a" data={data({ resources: null, error: "boom" })} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not read the node's resources. boom",
    );
  });
});
