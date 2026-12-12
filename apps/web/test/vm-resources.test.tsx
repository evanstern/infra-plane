// Spec 062 T013: the VM Resources tab: allocation, four charts with a timeframe switch, hints with
// evidence, passthrough devices, transcodes; Grow disk opens a plan; a hypervisor without history
// says so.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VmResources } from "../app/components/vm-resources";
import { ENTITY_TABS, visibleTabs } from "../app/lib/entity-tabs";
import {
  metricCharts,
  proposedDiskSize,
  transcodeHardwareText,
  type VmResourcesData,
} from "../app/lib/vm-resources";

const createPlan = vi.fn();
const getVmMetrics = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createPlan: (...a: unknown[]) => createPlan(...a),
}));
vi.mock("../app/lib/vm-resources", async (orig) => ({
  ...(await orig<typeof import("../app/lib/vm-resources")>()),
  getVmMetrics: (...a: unknown[]) => getVmMetrics(...a),
}));

beforeEach(() => {
  createPlan.mockReset();
  getVmMetrics.mockReset();
});
afterEach(cleanup);

const vm = { vmid: 9003, name: "demo-ci", status: "running", lock: null };

const point = (i: number, over: Partial<Record<string, number | null>> = {}) => ({
  at: new Date(Date.UTC(2026, 11, 12, 0, i * 30)).toISOString(),
  cpuPct: 20 + i,
  memPct: 90 + (i % 3),
  diskReadBps: 1024 * 1024,
  diskWriteBps: 2 * 1024 * 1024,
  netInBps: 4096,
  netOutBps: 8192,
  ...over,
});
const series = (timeframe: "hour" | "day" | "week") => ({
  supported: true as const,
  vmid: 9003,
  timeframe,
  points: [point(0), point(1), point(2, { cpuPct: null })],
  readAt: "2026-12-12T03:00:00.000Z",
});

const data = (over: Partial<VmResourcesData> = {}): VmResourcesData => ({
  resources: {
    supported: true,
    vmid: 9003,
    cores: 4,
    sockets: 1,
    memoryMiB: 4096,
    balloonMiB: null,
    disks: [{ id: "scsi0", sizeGiB: 32, storage: "local-example", bus: "scsi" }],
    devices: [{ id: "hostpci0", kind: "gpu", name: "GPU 0000:01:00" }],
    readAt: "2026-12-12T03:00:00.000Z",
  },
  metrics: series("day"),
  hints: {
    supported: true,
    vmid: 9003,
    hints: [
      {
        kind: "mem-over",
        severity: "warning",
        sentence: "Memory p95 was 94% of 4 GiB: consider 6 GiB.",
        evidence: "p95 94% over 7 days (336 points)",
        proposal: { memoryMiB: 6144 },
      },
      {
        kind: "disk-full",
        severity: "warning",
        sentence: "Disk scsi0 is 91% full; growing it to 40 GiB would give room.",
        evidence: "91% of 32 GiB used, as the hypervisor reports",
        proposal: { newSizeGiB: 40 },
      },
    ],
    readAt: "2026-12-12T03:00:00.000Z",
  },
  transcodes: {
    supported: true,
    vmid: 9003,
    servers: [{ name: "media-example", kind: "fake", reachable: true }],
    transcodes: [
      {
        server: "media-example",
        client: "Living room TV",
        item: "Example Film",
        codec: "h264",
        hardware: true,
      },
      {
        server: "media-example",
        client: "Phone",
        item: "Example Episode",
        codec: "h264",
        hardware: false,
      },
    ],
    readAt: "2026-12-12T03:00:00.000Z",
  },
  canGrow: true,
  error: null,
  ...over,
});

function renderTab(d: VmResourcesData, stale = false) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          { path: "x", element: <VmResources vm={vm} stale={stale} data={d} /> },
          { path: "plans/:id", element: <p>plan page</p> },
        ],
      },
    ],
    { initialEntries: ["/x"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("tab registration", () => {
  it("is a VM tab after Snapshots, shown only when the loader reports it", () => {
    const ids = ENTITY_TABS.vm.map((t) => t.id);
    expect(ids.indexOf("resources")).toBe(ids.indexOf("snapshots") + 1);
    expect(ENTITY_TABS.vm.find((t) => t.id === "resources")?.path).toBe("resources");
    expect(visibleTabs("vm", ["overview"]).map((t) => t.id)).toEqual(["overview"]);
    expect(visibleTabs("vm", ["overview", "resources"]).map((t) => t.id)).toEqual([
      "overview",
      "resources",
    ]);
  });
});

describe("chart helpers", () => {
  it("builds four charts, gaps left out, with the newest value as text", () => {
    const charts = metricCharts(series("day"));
    expect(charts.map((c) => c.id)).toEqual(["cpu", "memory", "disk", "network"]);
    const cpu = charts[0]?.payload;
    expect(cpu?.unit).toBe("%");
    expect(cpu?.series[0]?.points).toHaveLength(2);
    expect(charts[2]?.payload.series).toHaveLength(2);
    expect(charts[2]?.payload.lastValueText).toBe("1.0 MiB/s");
    expect(charts[3]?.payload.series.map((s) => s.label)).toEqual([
      "In per second",
      "Out per second",
    ]);
  });

  it("words transcodes and proposals", () => {
    expect(transcodeHardwareText(false)).toBe("software (GPU not used)");
    expect(transcodeHardwareText(true)).toBe("hardware");
    expect(transcodeHardwareText(null)).toBe("not reported");
    const hint = data().hints;
    const disk = hint?.supported ? hint.hints[1] : undefined;
    expect(disk && proposedDiskSize(disk)).toBe(40);
  });
});

describe("Resources tab", () => {
  it("shows allocation, four charts, hints with evidence, devices and transcodes", async () => {
    renderTab(data());
    expect(await screen.findByRole("heading", { name: "Allocation" })).toBeTruthy();
    expect(screen.getByText("4 (1 socket of 4)")).toBeTruthy();
    expect(screen.getByText("4.0 GiB".replace(".0", ""))).toBeTruthy();
    for (const name of ["CPU use", "Memory use", "Disk throughput", "Network throughput"]) {
      expect(screen.getByRole("heading", { name })).toBeTruthy();
    }
    expect(screen.getByText(/Memory p95 was 94% of 4 GiB/)).toBeTruthy();
    expect(screen.getByText(/Evidence: p95 94% over 7 days/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Passed-through devices" })).toBeTruthy();
    expect(screen.getByText("GPU, passed through")).toBeTruthy();
    expect(screen.getByText("software (GPU not used)")).toBeTruthy();
    expect(screen.getByText("hardware")).toBeTruthy();
  });

  it("switches the timeframe by reading that series", async () => {
    getVmMetrics.mockResolvedValue(series("week"));
    renderTab(data());
    await userEvent.click(await screen.findByRole("button", { name: "Last week" }));
    await waitFor(() => expect(getVmMetrics).toHaveBeenCalledWith(9003, "week"));
    expect(screen.getByRole("button", { name: "Last week" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("says history is not available when the hypervisor has no metrics", async () => {
    renderTab(
      data({
        metrics: { supported: false, reason: "the hypervisor adapter does not report VM metrics" },
        hints: { supported: false, reason: "no metrics" },
      }),
    );
    expect(await screen.findByText(/History is not available from this hypervisor/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Last week" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Right-sizing hints" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Allocation" })).toBeTruthy();
  });

  it("says why there are no hints", async () => {
    renderTab(
      data({
        hints: { supported: true, vmid: 9003, hints: [], readAt: "2026-12-12T03:00:00.000Z" },
      }),
    );
    expect(await screen.findByText(/at least 3 days of history/)).toBeTruthy();
  });

  it("shows no transcodes card when no media server is on the VM", async () => {
    renderTab(data({ transcodes: { supported: false, reason: "none" } }));
    await screen.findByRole("heading", { name: "Allocation" });
    expect(screen.queryByRole("heading", { name: "Transcodes" })).toBeNull();
  });

  it("marks an unreachable media server, not an empty list", async () => {
    renderTab(
      data({
        transcodes: {
          supported: true,
          vmid: 9003,
          servers: [{ name: "media-example", kind: "fake", reachable: false }],
          transcodes: [],
          readAt: "2026-12-12T03:00:00.000Z",
        },
      }),
    );
    expect(await screen.findByText(/Could not read media-example/)).toBeTruthy();
  });
});

describe("Grow disk", () => {
  it("makes a vm.disk.grow plan from a disk row and opens it", async () => {
    createPlan.mockResolvedValue({ id: "plan-1" });
    renderTab(data());
    await userEvent.click(
      await screen.findByRole("button", { name: "Grow disk scsi0 of demo-ci" }),
    );
    const size = screen.getByLabelText("New size of scsi0, in GiB");
    await userEvent.clear(size);
    await userEvent.type(size, "48");
    await userEvent.click(screen.getByRole("button", { name: "Make a plan" }));
    await waitFor(() =>
      expect(createPlan).toHaveBeenCalledWith(
        "vm.disk.grow",
        9003,
        { disk: "scsi0", newSizeGiB: 48 },
        "tok-1",
      ),
    );
    expect(await screen.findByText("plan page")).toBeTruthy();
  });

  it("offers Grow disk on a disk-full hint with the proposed size", async () => {
    createPlan.mockResolvedValue({ id: "plan-2" });
    renderTab(data());
    await userEvent.click(await screen.findByRole("button", { name: "Grow disk to 40 GiB" }));
    await waitFor(() =>
      expect(createPlan).toHaveBeenCalledWith(
        "vm.disk.grow",
        9003,
        { disk: "scsi0", newSizeGiB: 40 },
        "tok-1",
      ),
    );
  });

  it("shows the refusal when the plan is refused", async () => {
    createPlan.mockRejectedValue(new Error("A disk can only be grown, not shrunk."));
    renderTab(data());
    await userEvent.click(await screen.findByRole("button", { name: "Grow disk to 40 GiB" }));
    expect(await screen.findByText(/only be grown, not shrunk/)).toBeTruthy();
  });

  it("is not offered without the capability, or while the hypervisor is unreachable", async () => {
    const { unmount } = renderTab(data({ canGrow: false }));
    await screen.findByRole("heading", { name: "Allocation" });
    expect(screen.queryByRole("button", { name: /Grow disk/ })).toBeNull();
    unmount();
    renderTab(data(), true);
    await screen.findByRole("heading", { name: "Allocation" });
    expect(screen.queryByRole("button", { name: /Grow disk/ })).toBeNull();
  });
});
