// Spec 181 D9: Settings > Sandbox: the read-only row, the list, Close, and the off state.
import type { SandboxesResponse, SandboxView } from "@infra-plane/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SandboxSection } from "../app/components/settings/sandbox-section";
import { renderSection } from "./settings-harness";

const getSandboxes = vi.fn();
const closeSandbox = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getSandboxes: (...a: unknown[]) => getSandboxes(...a),
  closeSandbox: (...a: unknown[]) => closeSandbox(...a),
}));

beforeEach(() => {
  getSandboxes.mockReset();
  closeSandbox.mockReset();
});
afterEach(cleanup);

const row = (over: Partial<SandboxView> = {}): SandboxView => ({
  id: "sbx-1",
  adapter: "fake",
  image: "demo",
  purpose: "Check the stack plan",
  opener: { kind: "system" } as SandboxView["opener"],
  limits: { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 },
  network: "none",
  openedAt: "2026-01-01T00:00:00Z",
  lastUsedAt: "2026-01-01T00:00:00Z",
  closedAt: null,
  closeReason: null,
  closeError: null,
  ...over,
});
const status = (over: Partial<SandboxesResponse> = {}): SandboxesResponse => ({
  configured: true,
  adapter: "fake",
  defaults: { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 },
  maxOpen: 2,
  execTimeoutSec: 60,
  openCount: 1,
  lastReapAt: null,
  recipes: 3,
  sandboxes: [row()],
  ...over,
});

describe("Settings > Sandbox", () => {
  it("shows the adapter, limits and open count, and lists sandboxes", async () => {
    getSandboxes.mockResolvedValue(status());
    await renderSection("sandbox", <SandboxSection csrf="c" />);
    const s = await screen.findByTestId("sandbox-status");
    expect(s.textContent).toContain("fake");
    expect(s.textContent).toContain("1 of 2");
    expect(s.textContent).toContain("not yet");
    expect((await screen.findByTestId("sandbox-row-sbx-1")).textContent).toContain(
      "Check the stack plan",
    );
  });

  it("shows the adapter's runtime line when it gives one (spec 186)", async () => {
    getSandboxes.mockResolvedValue(
      status({ adapter: "container", detail: "docker, runsc, verified gVisor at 2026-01-01" }),
    );
    await renderSection("sandbox", <SandboxSection csrf="c" />);
    expect((await screen.findByTestId("sandbox-detail")).textContent).toBe(
      "docker, runsc, verified gVisor at 2026-01-01",
    );
  });

  it("closes an open sandbox and reloads", async () => {
    getSandboxes.mockResolvedValueOnce(status());
    getSandboxes.mockResolvedValue(
      status({
        openCount: 0,
        sandboxes: [row({ closedAt: "2026-01-01T00:01:00Z", closeReason: "closed" })],
      }),
    );
    closeSandbox.mockResolvedValue(row());
    await renderSection("sandbox", <SandboxSection csrf="c" />);
    const li = await screen.findByTestId("sandbox-row-sbx-1");
    await userEvent.click(within(li).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(closeSandbox).toHaveBeenCalledWith("sbx-1", "c"));
    expect((await screen.findByTestId("sandbox-row-sbx-1")).textContent).toContain(
      "closed (closed)",
    );
    expect(
      within(screen.getByTestId("sandbox-row-sbx-1")).queryByRole("button", { name: "Close" }),
    ).toBeNull();
  });

  it("says it is off when IP_SANDBOX is unset", async () => {
    getSandboxes.mockResolvedValue(
      status({
        configured: false,
        adapter: null,
        defaults: null,
        maxOpen: null,
        openCount: 0,
        sandboxes: [],
      }),
    );
    await renderSection("sandbox", <SandboxSection csrf="c" />);
    expect((await screen.findByText(/Sandboxes are off/)).textContent).toContain("IP_SANDBOX");
  });
});
