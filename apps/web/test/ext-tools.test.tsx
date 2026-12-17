// Spec 078 T014: "Tools here" groups pass-through tools under their server's name, and Settings →
// MCP servers offers each allowed tool with an effect class (a `read` carries a warning).
import type { AssistProfileView, McpUpstreamCheckResult } from "@infra-plane/contracts";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextBar } from "../app/components/assistant/context-bar";
import { McpServersCard } from "../app/components/settings/mcp-servers-section";
import { vmView } from "../app/lib/views";

vi.mock("~/lib/api", () => ({
  checkMcpUpstream: vi.fn(),
  disableMcpUpstream: vi.fn(),
  enableMcpUpstream: vi.fn(),
  getMcpUpstreams: vi.fn(),
  putMcpUpstream: vi.fn(),
  resetMcpUpstream: vi.fn(),
}));
afterEach(cleanup);

const profile: AssistProfileView = {
  id: "base",
  name: "This page",
  tools: [
    { id: "list_timeline", title: "list_timeline", effect: "read", inTurn: true },
    { id: "ext.demo.stats", title: "stats (demo)", effect: "read", inTurn: true, server: "demo" },
    {
      id: "ext.demo.restart_thing",
      title: "restart_thing (demo)",
      effect: "change",
      inTurn: true,
      server: "demo",
    },
  ],
  planKinds: [],
  count: 3,
  limit: 15,
  preamble: "p",
  suggestions: [],
  intents: ["navigate"],
};

describe("Tools here", () => {
  it("lists pass-through tools under their server name, apart from the view's and the base set", () => {
    const view = vmView({ vm: { name: "demo-web" } }, { params: { vmid: "9001" }, ancestors: [] });
    render(
      <ContextBar
        view={view as NonNullable<typeof view>}
        profileId="base"
        profileState={{ status: "ready", profile }}
        context={{}}
        leftOut={false}
        onLeftOutChange={() => {}}
        hasTurns={false}
        expanded
        onExpandedChange={() => {}}
      />,
    );
    const group = screen.getByRole("region", { name: "MCP server demo" });
    expect(within(group).getByText("ext.demo.stats")).toBeTruthy();
    expect(within(group).getByText("ext.demo.restart_thing")).toBeTruthy();
    expect(group.textContent).toContain("untrusted");
    const base = screen.getByRole("region", { name: "Base set" });
    expect(within(base).queryByText("ext.demo.stats")).toBeNull();
    expect(within(base).getByText("list_timeline")).toBeTruthy();
  });
});

const checked: McpUpstreamCheckResult = {
  name: "demo",
  result: "ok",
  detail: null,
  at: "2026-12-12T12:00:00.000Z",
  missingHeaders: [],
  missingOffered: ["gone"],
  tools: [
    {
      name: "stats",
      description: null,
      readOnlyHint: true,
      annotations: {},
      allowed: true,
      reason: "allow-list",
      offer: { effect: "read", state: "offered" },
    },
    {
      name: "wipe",
      description: null,
      readOnlyHint: false,
      annotations: {},
      allowed: false,
      reason: "not-in-allow-list",
      offer: null,
    },
  ],
};

describe("Settings: Offer to the assistant", () => {
  it("writes the offered list with the chosen effect, warns on read, and names a missing tool", async () => {
    const api = await import("~/lib/api");
    (api.checkMcpUpstream as ReturnType<typeof vi.fn>).mockResolvedValue(checked);
    const put = api.putMcpUpstream as ReturnType<typeof vi.fn>;
    put.mockResolvedValue({});
    const src = {
      url: "file",
      transport: null,
      enabled: "file",
      description: null,
      headers: null,
      timeoutMs: null,
      policy: "file",
      allowTools: "file",
      offered: "file",
      limits: null,
      delegation: null,
    } as const;
    const list = {
      mode: "fake",
      readOnly: false,
      note: null,
      upstreams: [
        {
          name: "demo",
          origin: "file",
          version: 3,
          url: "http://demo.example.internal/mcp",
          transport: "http",
          enabled: true,
          description: "",
          headers: [],
          timeoutMs: 15000,
          policy: "allowList",
          allowTools: ["stats"],
          offered: [{ tool: "stats", effect: "read" }],
          sources: src,
          status: "ok",
          toolCount: 2,
          lastCheck: null,
          protocolEra: null,
          limits: { perCaller: null, perUpstream: null },
          delegation: null,
          overrides: { offered: [{ tool: "stats", effect: "read" }] },
        },
      ],
    } as never;
    render(<McpServersCard list={list} csrf="tok" onChanged={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    await vi.waitFor(() => expect(api.checkMcpUpstream).toHaveBeenCalled());
    await vi.waitFor(() =>
      expect((screen.getByRole("button", { name: "Edit" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect((await screen.findByTestId("offered-demo")).textContent).toContain(
      "ext.demo.stats (read)",
    );
    await screen.findByText(/Check demo:/);
    expect(screen.getByTestId("missing-upstream").textContent).toContain("gone");
    expect(screen.getByTestId("read-warning-stats").textContent).toContain("without approval");
    expect(screen.getByText("allow the tool first")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Effect of stats"), { target: { value: "change" } });
    await vi.waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0]?.[1]).toMatchObject({
      offered: [{ tool: "stats", effect: "change" }],
    });
    expect(put.mock.calls[0]?.[2]).toBe(3);
  });
});
