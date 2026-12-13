// Spec 126 D8: Settings → Adapter plugins marks plugin-backed adapters out of process, and Check
// runs plugin.describe. The api module's calls are mocked.
import type { PluginsView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginsSection } from "../app/components/settings/plugins-section";

const getPlugins = vi.fn();
const checkPlugin = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getPlugins: (...a: unknown[]) => getPlugins(...a),
  checkPlugin: (...a: unknown[]) => checkPlugin(...a),
}));

beforeEach(() => {
  getPlugins.mockReset();
  checkPlugin.mockReset();
});
afterEach(cleanup);

const view: PluginsView = {
  plugins: [
    {
      name: "example",
      host: "plugin.example.internal:8787",
      usedBy: [
        { port: "checks", source: "example-checks" },
        { port: "expiry", source: "example-expiry" },
      ],
      lastCheck: null,
    },
  ],
};

describe("PluginsSection", () => {
  it("lists each plugin as out of process with its host and the sources that use it", async () => {
    getPlugins.mockResolvedValue(view);
    render(<PluginsSection csrf="t" />);
    const row = await screen.findByTestId("plugin-row-example");
    expect(within(row).getByText("out of process")).toBeTruthy();
    expect(within(row).getByText("plugin.example.internal:8787")).toBeTruthy();
    expect(within(row).getByText("example-checks")).toBeTruthy();
    expect(within(row).getByText("Not checked")).toBeTruthy();
  });

  it("Check shows the version the plugin describes, or the reason it failed", async () => {
    getPlugins.mockResolvedValue(view);
    checkPlugin.mockResolvedValueOnce({
      ok: true,
      at: "2026-03-01T10:00:00.000Z",
      pluginName: "example",
      version: "1.0.0",
      protocol: 1,
      ports: ["checks", "expiry"],
      error: null,
    });
    render(<PluginsSection csrf="t" />);
    const row = await screen.findByTestId("plugin-row-example");
    await userEvent.click(within(row).getByRole("button", { name: "Check" }));
    await waitFor(() => expect(within(row).getAllByText("1.0.0").length).toBe(2));
    expect(checkPlugin).toHaveBeenCalledWith("example", "t");
    expect(row.textContent).toContain("protocol 1");

    checkPlugin.mockResolvedValueOnce({
      ok: false,
      at: "2026-03-01T10:05:00.000Z",
      pluginName: null,
      version: null,
      protocol: null,
      ports: [],
      error: "Unreachable: plugin example is unreachable",
    });
    await userEvent.click(within(row).getByRole("button", { name: "Check" }));
    await waitFor(() => expect(row.textContent).toContain("plugin example is unreachable"));
  });

  it("renders nothing when no plugin is configured", async () => {
    getPlugins.mockResolvedValue({ plugins: [] });
    const { container } = render(<PluginsSection csrf="t" />);
    await waitFor(() => expect(getPlugins).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector("#plugins")).toBeNull());
  });
});
