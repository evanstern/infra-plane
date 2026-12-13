// Spec 129: the device pages and actions. Adopt and Ignore make plans through the plan API and open
// them (nothing is written until an operator approves); the Inbox kind has an evidence body; the
// tree has an Unadopted group only while a device is unknown; Settings shows the last import.
import type { DeviceView, DiscoveryStatusView } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceActions } from "../app/components/discovery/device-actions";
import { DeviceFacts } from "../app/components/discovery/device-facts";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { DiscoverySection } from "../app/components/settings/discovery-section";
import { slugOf } from "../app/lib/discovery";
import { buildEstateTree } from "../app/lib/tree";

const createDeviceAdoptPlan = vi.fn();
const createDeviceIgnorePlan = vi.fn();
const createNetworkScanPlan = vi.fn();
const getDiscoveryStatus = vi.fn();
const importDiscovery = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createDeviceAdoptPlan: (...a: unknown[]) => createDeviceAdoptPlan(...a),
  createDeviceIgnorePlan: (...a: unknown[]) => createDeviceIgnorePlan(...a),
  createNetworkScanPlan: (...a: unknown[]) => createNetworkScanPlan(...a),
  getDiscoveryStatus: (...a: unknown[]) => getDiscoveryStatus(...a),
  importDiscovery: (...a: unknown[]) => importDiscovery(...a),
}));

beforeEach(() => {
  for (const m of [
    createDeviceAdoptPlan,
    createDeviceIgnorePlan,
    createNetworkScanPlan,
    getDiscoveryStatus,
    importDiscovery,
  ]) {
    m.mockReset();
  }
});
afterEach(cleanup);

const device = (over: Partial<DeviceView> = {}): DeviceView => ({
  key: "02-00-00-00-00-0a",
  state: "unknown",
  mac: "02:00:00:00:00:0a",
  ip: "192.0.2.10",
  hostname: "Label Printer.example",
  vendor: "Example Printers",
  name: null,
  ports: null,
  sources: ["lan"],
  firstSeen: "2026-12-01T00:00:00.000Z",
  lastSeen: "2026-12-12T00:00:00.000Z",
  ignoredReason: null,
  ignoredAt: null,
  returnedBecause: null,
  adoptedAt: null,
  adoptedBy: null,
  catalogName: null,
  ...over,
});

const inRouter = (element: React.ReactNode, entry = "/x") =>
  render(
    <RouterProvider
      router={createMemoryRouter(
        [
          { path: "/x", element },
          { path: "/plans/:id", element: <p>plan page</p> },
        ],
        { initialEntries: [entry] },
      )}
    />,
  );

describe("slugOf", () => {
  it("makes a catalog name from a hostname", () => {
    expect(slugOf("Label Printer.example")).toBe("label-printer-example");
    expect(slugOf(null)).toBe("");
  });
});

describe("DeviceActions", () => {
  it("plans an adoption with the typed name and purpose, then opens the plan", async () => {
    createDeviceAdoptPlan.mockResolvedValue({ id: "urn:plan:1" });
    inRouter(<DeviceActions device={device()} />);
    await userEvent.click(screen.getByRole("button", { name: "Adopt" }));
    const form = screen.getByRole("form", { name: "Adopt device" });
    expect((within(form).getByLabelText("Catalog name") as HTMLInputElement).value).toBe(
      "label-printer-example",
    );
    await userEvent.type(within(form).getByLabelText("What it is for"), "Prints labels");
    await userEvent.click(within(form).getByRole("button", { name: "Plan the adoption" }));
    await screen.findByText("plan page");
    expect(createDeviceAdoptPlan).toHaveBeenCalledWith(
      { key: "02-00-00-00-00-0a", name: "label-printer-example", purpose: "Prints labels" },
      null,
    );
  });

  it("plans an ignore with an optional reason", async () => {
    createDeviceIgnorePlan.mockResolvedValue({ id: "urn:plan:2" });
    inRouter(<DeviceActions device={device()} />);
    await userEvent.click(screen.getByRole("button", { name: "Ignore" }));
    const form = screen.getByRole("form", { name: "Ignore device" });
    await userEvent.type(within(form).getByLabelText("Reason (optional)"), "a neighbour's");
    await userEvent.click(within(form).getByRole("button", { name: "Plan the ignore" }));
    await screen.findByText("plan page");
    expect(createDeviceIgnorePlan).toHaveBeenCalledWith(
      { key: "02-00-00-00-00-0a", reason: "a neighbour's" },
      null,
    );
  });

  it("opens the adopt form when the Inbox link says ?adopt=1, and offers nothing for an adopted device", async () => {
    inRouter(<DeviceActions device={device()} />, "/x?adopt=1");
    expect(screen.getByRole("form", { name: "Adopt device" })).toBeTruthy();
    cleanup();
    inRouter(<DeviceActions device={device({ state: "adopted" })} />);
    expect(screen.queryByRole("button", { name: "Adopt" })).toBeNull();
  });

  it("shows a refused plan as an alert", async () => {
    createDeviceIgnorePlan.mockRejectedValue(new Error("Request failed (409): already ignored"));
    inRouter(<DeviceActions device={device()} />);
    await userEvent.click(screen.getByRole("button", { name: "Ignore" }));
    await userEvent.click(screen.getByRole("button", { name: "Plan the ignore" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already ignored");
  });
});

describe("DeviceFacts", () => {
  it("shows identity, sources and what a scan has not seen", () => {
    inRouter(<DeviceFacts device={device()} />);
    expect(screen.getByText("02:00:00:00:00:0a")).toBeTruthy();
    expect(screen.getByText("not scanned")).toBeTruthy();
    expect(screen.getByText("lan")).toBeTruthy();
  });

  it("links an adopted device to its catalog entry", () => {
    inRouter(
      <DeviceFacts
        device={device({
          state: "adopted",
          catalogName: "label-printer",
          adoptedAt: "2026-12-12T00:00:00.000Z",
        })}
      />,
    );
    expect(screen.getByRole("link", { name: "label-printer" }).getAttribute("href")).toBe(
      "/estate/services/label-printer",
    );
  });
});

describe("the Inbox kind and the tree", () => {
  it("registers an evidence body for device.unknown", () => {
    expect(evidenceBodyFor("device.unknown")).not.toBeNull();
  });

  it("adds an Unadopted group only while a device is unknown", () => {
    const inv = { nodes: [], vms: [] } as never;
    const without = buildEstateTree(
      inv,
      [],
      undefined,
      [],
      { entries: [], rows: [] },
      [],
      [],
      [],
      [device({ state: "ignored" })],
    );
    expect(without.children.some((c) => c.id === "group:unadopted")).toBe(false);
    const withOne = buildEstateTree(
      inv,
      [],
      undefined,
      [],
      { entries: [], rows: [] },
      [],
      [],
      [],
      [device()],
    );
    const group = withOne.children.find((c) => c.id === "group:unadopted");
    expect(group?.children.map((c) => [c.name, c.to])).toEqual([
      ["Label Printer.example", "/estate/devices/02-00-00-00-00-0a"],
    ]);
    expect(group?.flag).toMatchObject({ family: "Device", state: "unknown" });
  });
});

describe("Settings > Discovery and source of truth", () => {
  const status = (over: Partial<DiscoveryStatusView> = {}): DiscoveryStatusView => ({
    configured: true,
    instances: [
      {
        name: "lan",
        kind: "pihole-dhcp",
        passive: true,
        scan: false,
        lastObserveAt: null,
        error: "Unreachable",
        sightings: 0,
      },
    ],
    subnets: [{ cidr: "192.0.2.0/24", probes: ["ping"], instance: "scanner", lastScanAt: null }],
    sourceOfTruth: {
      name: "netbox",
      kind: "netbox",
      lastImportAt: "2026-12-12T00:00:00.000Z",
      devices: 3,
      addresses: 4,
      prefixes: 1,
      error: null,
    },
    counts: { unknown: 1, adopted: 0, ignored: 0 },
    forgetDays: 30,
    ...over,
  });

  it("shows an instance's error word, the last import, and opens a scan plan on Scan now", async () => {
    getDiscoveryStatus.mockResolvedValue(status());
    createNetworkScanPlan.mockResolvedValue({ id: "urn:plan:3" });
    inRouter(<DiscoverySection csrf={null} />);
    expect(await screen.findByText(/failed: Unreachable/)).toBeTruthy();
    expect(screen.getByText(/3 devices, 4 addresses, 1 prefixes/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Scan 192.0.2.0/24 now" }));
    await screen.findByText("plan page");
    expect(createNetworkScanPlan).toHaveBeenCalledWith("192.0.2.0/24", ["ping"], null);
  });

  it("is absent when discovery is not configured", async () => {
    getDiscoveryStatus.mockResolvedValue(status({ configured: false }));
    const { container } = inRouter(<DiscoverySection csrf={null} />);
    await vi.waitFor(() => expect(getDiscoveryStatus).toHaveBeenCalled());
    expect(container.querySelector("[data-slot=discovery-settings]")).toBeNull();
  });

  it("imports now and reloads", async () => {
    getDiscoveryStatus.mockResolvedValue(status());
    importDiscovery.mockResolvedValue(status());
    inRouter(<DiscoverySection csrf={null} />);
    await userEvent.click(await screen.findByRole("button", { name: "Import now" }));
    await vi.waitFor(() => expect(importDiscovery).toHaveBeenCalledWith(null));
  });
});
