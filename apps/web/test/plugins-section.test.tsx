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
    expect(within(row).getByText("Not checked yet.")).toBeTruthy();
    expect(within(row).queryByText("plugin.example.internal:8787")).toBeNull();
    expect(within(row).queryByText("example-checks")).toBeNull();
    await userEvent.click(within(row).getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("plugin.example.internal:8787")).toBeTruthy();
    expect(within(dialog).getByText("example-checks")).toBeTruthy();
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
    await waitFor(() => expect(within(row).getByText("Reached, v1.0.0.")).toBeTruthy());
    expect(checkPlugin).toHaveBeenCalledWith("example", "t");
    await userEvent.click(within(row).getByRole("button", { name: "Details" }));
    expect((await screen.findByRole("dialog")).textContent).toContain("protocol 1");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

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
    expect(within(row).getByText("Fails")).toBeTruthy();
  });

  it("renders nothing when no plugin is configured", async () => {
    getPlugins.mockResolvedValue({ plugins: [] });
    const { container } = render(<PluginsSection csrf="t" />);
    await waitFor(() => expect(getPlugins).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector("#plugins")).toBeNull());
  });
});
