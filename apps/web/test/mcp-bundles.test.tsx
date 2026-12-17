// Spec 178 D1, D4: Settings → MCP servers → Tool bundles: rows, the editor (tools one per row,
// version sent, conflict kept open), and the read-only limit status. The api module is mocked.
import type { McpBundleList, McpBundleView } from "@infra-plane/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { McpServersSection } from "../app/components/settings/mcp-servers-section";
import { ApiError } from "../app/lib/api";
import { renderSection } from "./settings-harness";

const getMcpUpstreams = vi.fn();
const getMcpBundles = vi.fn();
const putMcpBundle = vi.fn();
const resetMcpBundle = vi.fn();
const toggleMcpBundle = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getMcpUpstreams: (...a: unknown[]) => getMcpUpstreams(...a),
  getMcpBundles: (...a: unknown[]) => getMcpBundles(...a),
  putMcpBundle: (...a: unknown[]) => putMcpBundle(...a),
  resetMcpBundle: (...a: unknown[]) => resetMcpBundle(...a),
  toggleMcpBundle: (...a: unknown[]) => toggleMcpBundle(...a),
}));

beforeEach(() => {
  for (const m of [getMcpUpstreams, getMcpBundles, putMcpBundle, resetMcpBundle, toggleMcpBundle]) {
    m.mockReset();
  }
  getMcpUpstreams.mockResolvedValue({ mode: "http", readOnly: false, note: null, upstreams: [] });
});
afterEach(cleanup);

const bundle: McpBundleView = {
  name: "triage",
  origin: "file",
  version: null,
  enabled: true,
  description: "Read tools",
  tools: ["ext.demo.echo", "ext.demo.get_*"],
  searchOnly: false,
  unknownUpstreams: [],
  sources: {
    description: "file",
    tools: "file",
    enabled: "file",
    searchOnly: null,
    limits: "file",
  },
  limits: {
    perCaller: { rate: 30, burst: 5, source: "own" },
    perUpstream: { rate: 120, burst: 20, source: "own", available: 17.4 },
  },
  path: "/mcp/gateway/bundle/triage",
  overrides: {},
};
const list = (over: Partial<McpBundleList> = {}): McpBundleList => ({
  bundles: [bundle],
  searchEnabled: true,
  ...over,
});

describe("tool bundles in Settings", () => {
  it("lists bundles and shows their limits read-only with the fill", async () => {
    getMcpBundles.mockResolvedValue(list());
    await renderSection("mcp-servers", <McpServersSection csrf="c" />);
    const row = await screen.findByTestId("bundle-row-triage");
    expect(row.textContent).toContain("2 tool entries");
    await userEvent.click(within(row).getByRole("button", { name: "Edit" }));
    const status = await screen.findByTestId("limit-status");
    expect(status.textContent).toContain("30 calls a minute per caller, burst 5");
    expect(status.textContent).toContain("17 left now");
    expect(screen.getByText("/mcp/gateway/bundle/triage")).toBeTruthy();
  });

  it("saves the tools one per row with the version the editor saw", async () => {
    getMcpBundles.mockResolvedValue(list({ bundles: [{ ...bundle, version: 3, origin: "app" }] }));
    putMcpBundle.mockResolvedValue(bundle);
    await renderSection("mcp-servers", <McpServersSection csrf="c" />);
    await userEvent.click(
      within(await screen.findByTestId("bundle-row-triage")).getByRole("button", { name: "Edit" }),
    );
    const tools = await screen.findByLabelText("Tools");
    await userEvent.clear(tools);
    await userEvent.type(tools, "ext.demo.echo");
    await userEvent.click(screen.getByRole("button", { name: "Save bundle" }));
    await waitFor(() =>
      expect(putMcpBundle).toHaveBeenCalledWith(
        "triage",
        { description: "Read tools", tools: ["ext.demo.echo"], searchOnly: false },
        3,
        "c",
      ),
    );
  });

  it("keeps the form open with a reload prompt on a stale version", async () => {
    getMcpBundles.mockResolvedValue(list());
    putMcpBundle.mockRejectedValue(
      new ApiError("Request failed (409)", 409, "mcp_bundle.conflict", {}),
    );
    await renderSection("mcp-servers", <McpServersSection csrf="c" />);
    await userEvent.click(
      within(await screen.findByTestId("bundle-row-triage")).getByRole("button", { name: "Edit" }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Save bundle" }));
    expect(await screen.findByText("Someone changed this bundle; reload")).toBeTruthy();
  });

  it("adds a bundle and checks the name and the tools before sending", async () => {
    getMcpBundles.mockResolvedValue(list({ bundles: [] }));
    putMcpBundle.mockResolvedValue(bundle);
    await renderSection("mcp-servers", <McpServersSection csrf="c" />);
    await userEvent.click(await screen.findByRole("button", { name: "Add bundle" }));
    await userEvent.click(screen.getByRole("button", { name: "Save bundle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("lower-case slug");
    await userEvent.type(screen.getByLabelText("Bundle name"), "mine");
    await userEvent.click(screen.getByRole("button", { name: "Save bundle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("at least one tool");
    await userEvent.type(screen.getByLabelText("Tools"), "ext.demo.*");
    await userEvent.click(screen.getByRole("button", { name: "Save bundle" }));
    await waitFor(() =>
      expect(putMcpBundle).toHaveBeenCalledWith(
        "mine",
        { description: "", tools: ["ext.demo.*"], searchOnly: false },
        null,
        "c",
      ),
    );
  });
});
