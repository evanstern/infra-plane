// Spec 077 T010: Settings → MCP servers. The table (source marks, status, policy warning, tool count,
// last check), Check with the tool verdicts, the add/edit form (header NAMES only, client checks,
// version sent, conflict kept open), and the row actions. The api module's gateway calls are mocked.
import type {
  McpUpstreamCheckResult,
  McpUpstreamList,
  McpUpstreamView,
} from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { McpServersSection } from "../app/components/settings/mcp-servers-section";
import { ApiError } from "../app/lib/api";
import {
  fieldsFromUpstreamForm,
  formFromUpstream,
  parseHeaderRows,
  parseKeyUpstreams,
} from "../app/lib/mcp-upstreams";
import { renderSection } from "./settings-harness";

const getMcpUpstreams = vi.fn();
const putMcpUpstream = vi.fn();
const disableMcpUpstream = vi.fn();
const enableMcpUpstream = vi.fn();
const resetMcpUpstream = vi.fn();
const checkMcpUpstream = vi.fn();
const getMcpBundles = vi.fn();
const getGatewayCallers = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getMcpUpstreams: (...a: unknown[]) => getMcpUpstreams(...a),
  putMcpUpstream: (...a: unknown[]) => putMcpUpstream(...a),
  disableMcpUpstream: (...a: unknown[]) => disableMcpUpstream(...a),
  enableMcpUpstream: (...a: unknown[]) => enableMcpUpstream(...a),
  resetMcpUpstream: (...a: unknown[]) => resetMcpUpstream(...a),
  checkMcpUpstream: (...a: unknown[]) => checkMcpUpstream(...a),
  getMcpBundles: (...a: unknown[]) => getMcpBundles(...a),
  getGatewayCallers: (...a: unknown[]) => getGatewayCallers(...a),
}));

beforeEach(() => {
  for (const m of [
    getMcpUpstreams,
    putMcpUpstream,
    disableMcpUpstream,
    enableMcpUpstream,
    resetMcpUpstream,
    checkMcpUpstream,
    getMcpBundles,
    getGatewayCallers,
  ]) {
    m.mockReset();
  }
  getMcpBundles.mockResolvedValue({ bundles: [], searchEnabled: false });
  getGatewayCallers.mockResolvedValue(callersOff);
});
afterEach(cleanup);

const callersOff = {
  oauth: { enabled: false, issuer: null, audience: null, upstreamsClaim: "mcp_upstreams" },
  delegation: { adapters: [] },
};
const src = (s: "file" | "app" | null) => ({
  url: s,
  transport: null,
  enabled: s,
  description: s,
  headers: s,
  timeoutMs: null,
  policy: s,
  allowTools: s,
  offered: null,
  limits: null,
  delegation: null,
});
const fileUp: McpUpstreamView = {
  name: "wiki",
  origin: "file",
  version: null,
  url: "http://wiki.example.internal/mcp",
  transport: "http",
  enabled: true,
  description: "Wiki tools",
  headers: [
    {
      name: "Authorization",
      valueRef: { kind: "env", name: "IP_MCP_WIKI_TOKEN" },
      status: "missing",
    },
  ],
  timeoutMs: 15000,
  policy: "readOnly",
  allowTools: [],
  offered: [],
  sources: src("file"),
  status: "header-missing:IP_MCP_WIKI_TOKEN",
  toolCount: null,
  lastCheck: null,
  protocolEra: null,
  limits: {
    perCaller: { rate: 30, burst: 5, source: "own" },
    perUpstream: null,
  },
  delegation: null,
  overrides: {},
};
const appUp: McpUpstreamView = {
  ...fileUp,
  name: "notes",
  origin: "app",
  version: 2,
  url: "http://notes.example.internal/mcp",
  headers: [],
  policy: "all",
  allowTools: [],
  offered: [],
  status: "ok",
  toolCount: 3,
  lastCheck: { result: "ok", at: "2026-12-12T12:00:00.000Z", detail: null },
  protocolEra: { era: "2026", checkedAt: "2026-12-12T12:00:00.000Z", tasks: false },
  sources: src("app"),
  overrides: { url: "http://notes.example.internal/mcp", policy: "all" },
};
const list = (over: Partial<McpUpstreamList> = {}): McpUpstreamList => ({
  mode: "http",
  readOnly: false,
  note: null,
  upstreams: [fileUp, appUp],
  ...over,
});
const checked: McpUpstreamCheckResult = {
  name: "notes",
  result: "ok",
  detail: null,
  at: "2026-12-12T12:00:00.000Z",
  missingHeaders: [],
  missingOffered: [],
  tools: [
    {
      name: "echo",
      description: null,
      readOnlyHint: true,
      annotations: {},
      allowed: true,
      reason: "read-only",
      offer: null,
    },
    {
      name: "restart_thing",
      description: null,
      readOnlyHint: false,
      annotations: {},
      allowed: false,
      reason: "not-read-only",
      offer: null,
    },
    {
      name: "mystery",
      description: null,
      readOnlyHint: null,
      annotations: {},
      allowed: false,
      reason: "not-read-only",
      offer: null,
    },
  ],
};

async function show(l: McpUpstreamList) {
  getMcpUpstreams.mockResolvedValue(l);
  await renderSection("mcp-servers", <McpServersSection csrf="tok-1" />);
}
const rowOf = (name: string) => screen.getByTestId(`mcp-row-${name}`);
async function openEdit(name: string) {
  await userEvent.click(within(rowOf(name)).getByRole("button", { name: "Edit" }));
  return within(await screen.findByRole("dialog"));
}
async function closeDialog() {
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("the rows", () => {
  it("shows the name and the status in words with the tools offered; the rest is in Edit", async () => {
    await show(list());
    const r1 = within(rowOf("wiki"));
    expect(r1.getByText(/Header missing: IP_MCP_WIKI_TOKEN\./)).toBeTruthy();
    expect(r1.queryByText("http://wiki.example.internal/mcp")).toBeNull();
    expect(r1.queryByText("readOnly")).toBeNull();
    expect(r1.queryByRole("button", { name: /Disable|Reset/ })).toBeNull();
    const r2 = within(rowOf("notes"));
    expect(r2.getByText(/Reached\. \d+ of 3 tools offered\./)).toBeTruthy();
    expect(r2.queryByTestId("policy-all-warning")).toBeNull();

    const e1 = await openEdit("wiki");
    expect(e1.getByText("from config")).toBeTruthy();
    expect(e1.getByText("http://wiki.example.internal/mcp")).toBeTruthy();
    expect(e1.getByTestId("header-IP_MCP_WIKI_TOKEN").textContent).toBe("missing");
    expect(e1.getByText(/header missing: IP_MCP_WIKI_TOKEN/)).toBeTruthy();
    expect(e1.getByText("readOnly")).toBeTruthy();
    expect(e1.getByText("never")).toBeTruthy();
    await closeDialog();
    const e2 = await openEdit("notes");
    expect(e2.getByTestId("policy-all-warning")).toBeTruthy();
    expect(e2.getByText(/ok, /)).toBeTruthy();
  });

  it("shows the protocol era the probe found, or that none was probed (spec 175 D9)", async () => {
    await show(list());
    await openEdit("wiki");
    expect(screen.getByTestId("protocol-wiki").textContent).toBe("not probed yet");
    await closeDialog();
    await openEdit("notes");
    expect(screen.getByTestId("protocol-notes").textContent).toMatch(
      /^MCP 2026-07-28 \(stateless\), probed /,
    );
    await closeDialog();
    cleanup();
    await show(
      list({
        upstreams: [
          {
            ...fileUp,
            protocolEra: { era: "2025", checkedAt: "2026-12-12T12:00:00.000Z", tasks: false },
          },
        ],
      }),
    );
    await openEdit("wiki");
    expect(screen.getByTestId("protocol-wiki").textContent).toMatch(
      /^MCP 2025 \(initialize and sessions\)/,
    );
  });

  it("words a disabled server and an empty list", async () => {
    await show(list({ upstreams: [{ ...fileUp, enabled: false, status: "disabled" }] }));
    expect(within(rowOf("wiki")).getByText(/Disabled\./)).toBeTruthy();
    cleanup();
    await show(list({ upstreams: [] }));
    expect(screen.getByText("No MCP server is set up yet.")).toBeTruthy();
  });

  it("shows the demo note and holds no header value anywhere", async () => {
    await show(list({ mode: "fake", note: "Demo mode: ..." }));
    expect(screen.getByRole("note").textContent).toContain("Demo mode");
    expect(document.body.textContent).not.toMatch(/Bearer|sentinel/);
  });
});

describe("Check", () => {
  it("shows each tool with its read-only mark and whether the policy allows it", async () => {
    await show(list());
    checkMcpUpstream.mockResolvedValue(checked);
    await userEvent.click(within(rowOf("notes")).getByRole("button", { name: "Check" }));
    await waitFor(() => expect(checkMcpUpstream).toHaveBeenCalledWith("notes", "tok-1"));
    await openEdit("notes");
    await screen.findByText(/Check notes:/);
    const echo = within(screen.getByTestId("tool-echo"));
    expect(echo.getByText("read-only")).toBeTruthy();
    expect(echo.getByText(/allowed \(read-only\)/)).toBeTruthy();
    const restart = within(screen.getByTestId("tool-restart_thing"));
    expect(restart.getByText("not read-only")).toBeTruthy();
    expect(restart.getByText(/blocked \(not-read-only\)/)).toBeTruthy();
    expect(within(screen.getByTestId("tool-mystery")).getByText("not stated")).toBeTruthy();
  });

  it("Allow adds a blocked tool to the allowed tools with the stored version", async () => {
    await show(list());
    checkMcpUpstream.mockResolvedValue(checked);
    putMcpUpstream.mockResolvedValue(appUp);
    await userEvent.click(within(rowOf("notes")).getByRole("button", { name: "Check" }));
    await waitFor(() => expect(checkMcpUpstream).toHaveBeenCalled());
    await openEdit("notes");
    await screen.findByText(/Check notes:/);
    expect(screen.queryByRole("button", { name: "Allow echo" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Allow restart_thing" }));
    await waitFor(() => expect(putMcpUpstream).toHaveBeenCalled());
    const [name, fields, version] = putMcpUpstream.mock.calls[0] ?? [];
    expect(name).toBe("notes");
    expect((fields as { allowTools: string[] }).allowTools).toContain("restart_thing");
    expect(version).toBe(appUp.version);
  });

  it("says what failed and keeps the page", async () => {
    await show(list());
    checkMcpUpstream.mockResolvedValue({
      ...checked,
      result: "header-missing",
      detail: "header variable not set: IP_MCP_WIKI_TOKEN",
      missingHeaders: ["IP_MCP_WIKI_TOKEN"],
      tools: [],
    });
    await userEvent.click(within(rowOf("wiki")).getByRole("button", { name: "Check" }));
    await waitFor(() => expect(checkMcpUpstream).toHaveBeenCalledWith("wiki", "tok-1"));
    await openEdit("wiki");
    expect(await screen.findByText(/a header variable is not set/)).toBeTruthy();
    await closeDialog();
    checkMcpUpstream.mockRejectedValue(new Error("boom"));
    await userEvent.click(within(rowOf("notes")).getByRole("button", { name: "Check" }));
    expect(await screen.findByText(/Check failed: boom/)).toBeTruthy();
  });
});

describe("row actions", () => {
  it("disables and enables with the stored version, then reloads", async () => {
    await show(list());
    disableMcpUpstream.mockResolvedValue({ ...appUp, enabled: false });
    await userEvent.click((await openEdit("notes")).getByRole("button", { name: "Disable" }));
    expect(disableMcpUpstream).toHaveBeenCalledWith("notes", 2, "tok-1");
    await waitFor(() => expect(getMcpUpstreams).toHaveBeenCalledTimes(2));
  });

  it("resets with its confirm text: a file server returns to the file, an app server is removed", async () => {
    await show(
      list({ upstreams: [{ ...fileUp, version: 1, overrides: { policy: "all" } }, appUp] }),
    );
    await userEvent.click((await openEdit("wiki")).getByRole("button", { name: "Reset" }));
    expect(await screen.findByText(/goes back to its values in the config file/)).toBeTruthy();
    expect(screen.getByText(/the tool policy/)).toBeTruthy();
    resetMcpUpstream.mockResolvedValue({ name: "wiki", removed: {}, upstream: fileUp });
    await userEvent.click(screen.getByRole("button", { name: "Reset to file values" }));
    expect(resetMcpUpstream).toHaveBeenCalledWith("wiki", 1, "tok-1");
    await userEvent.click((await openEdit("notes")).getByRole("button", { name: "Reset" }));
    expect(await screen.findByText(/exists only in the app/)).toBeTruthy();
  });

  it("has no Reset for a file server the app has not touched", async () => {
    await show(list());
    expect((await openEdit("wiki")).queryByRole("button", { name: "Reset" })).toBeNull();
  });
});

describe("the form", () => {
  it("adds a server: client checks first, then PUT with a null version", async () => {
    await show(list());
    await userEvent.click(screen.getByRole("button", { name: "Add server" }));
    await userEvent.click(screen.getByRole("button", { name: "Save server" }));
    expect(await screen.findByText(/lower-case name/)).toBeTruthy();
    expect(putMcpUpstream).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Name"), "calc");
    await userEvent.type(screen.getByLabelText("URL"), "http://calc.example.internal/mcp");
    await userEvent.type(screen.getByLabelText("Headers"), "Authorization = IP_MCP_CALC_TOKEN");
    putMcpUpstream.mockResolvedValue({ ...appUp, name: "calc" });
    await userEvent.click(screen.getByRole("button", { name: "Save server" }));
    await waitFor(() => expect(putMcpUpstream).toHaveBeenCalled());
    expect(putMcpUpstream).toHaveBeenCalledWith(
      "calc",
      {
        url: "http://calc.example.internal/mcp",
        headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_MCP_CALC_TOKEN" } }],
      },
      null,
      "tok-1",
    );
  });

  it("keeps the form open with the edits on a conflict", async () => {
    await show(list());
    await openEdit("notes");
    await userEvent.type(screen.getByLabelText("Description (optional)"), " more");
    putMcpUpstream.mockRejectedValue(
      new ApiError("Request failed (409)", 409, "mcp_upstream.conflict", { current: appUp }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save server" }));
    expect(await screen.findByText("Someone changed this server; reload")).toBeTruthy();
    expect(putMcpUpstream.mock.calls[0]?.[2]).toBe(2);
    expect((screen.getByLabelText("Description (optional)") as HTMLInputElement).value).toContain(
      "more",
    );
  });
});

describe("delegation (spec 180)", () => {
  it("says an upstream with no delegation sends the configured header", async () => {
    await show(list());
    const e1 = await openEdit("wiki");
    expect(e1.getByTestId("delegation-wiki").textContent).toMatch(/none/);
  });

  it("shows the adapter, audience and scopes of a delegated upstream", async () => {
    const delegated: McpUpstreamView = {
      ...appUp,
      delegation: {
        adapter: "self-issued",
        audience: "https://notes.example.internal",
        scopes: ["notes.read"],
      },
    };
    await show(list({ upstreams: [fileUp, delegated] }));
    const e = await openEdit("notes");
    expect(e.getByTestId("delegation-notes").textContent).toBe(
      "self-issued, audience https://notes.example.internal, scopes notes.read",
    );
  });

  it("saves the delegation chosen in the form, and asks for an audience first", async () => {
    // Fill the fields with one paste each, not `type`: ~100 keystrokes re-render the whole section
    // once apiece, with a timer tick between them, which a loaded CI runner stretched past the 5 s
    // test timeout (PR 195). The values reaching the form are the same.
    const fill = async (label: string, value: string) => {
      await userEvent.click(screen.getByLabelText(label));
      await userEvent.paste(value);
    };
    await show(list());
    await userEvent.click(screen.getByRole("button", { name: "Add server" }));
    await fill("Name", "calc");
    await fill("URL", "http://calc.example.internal/mcp");
    await userEvent.selectOptions(screen.getByLabelText("Delegation adapter"), "self-issued");
    await userEvent.click(screen.getByRole("button", { name: "Save server" }));
    expect(await screen.findByText(/audience the upstream expects is required/)).toBeTruthy();
    expect(putMcpUpstream).not.toHaveBeenCalled();
    await fill("Delegation audience", "https://calc.example.internal");
    await fill("Delegation scopes (optional)", "calc.read");
    putMcpUpstream.mockResolvedValue({ ...appUp, name: "calc" });
    await userEvent.click(screen.getByRole("button", { name: "Save server" }));
    await waitFor(() => expect(putMcpUpstream).toHaveBeenCalled());
    expect(putMcpUpstream.mock.calls[0]?.[1]).toMatchObject({
      delegation: {
        adapter: "self-issued",
        audience: "https://calc.example.internal",
        scopes: ["calc.read"],
      },
    });
  });

  it("choosing none drops the app's delegation", () => {
    const delegated: McpUpstreamView = {
      ...appUp,
      delegation: { adapter: "fake", audience: "https://x.example.internal" },
      overrides: {
        ...appUp.overrides,
        delegation: { adapter: "fake", audience: "https://x.example.internal" },
      },
    };
    const form = { ...formFromUpstream(delegated), delegationAdapter: "" as const };
    const r = fieldsFromUpstreamForm(form, delegated);
    expect(r.ok && r.fields.delegation).toBeFalsy();
  });
});

describe("callers and delegation status (spec 180)", () => {
  it("says both are off by default", async () => {
    await show(list());
    expect((await screen.findByTestId("oauth-state")).textContent).toBe("off");
    expect(screen.getByTestId("delegation-adapters").textContent).toBe("none");
  });

  it("shows the issuer and the adapters that are on, and no secret", async () => {
    getGatewayCallers.mockResolvedValue({
      oauth: {
        enabled: true,
        issuer: "https://auth.example.internal/realms/ops",
        audience: "https://gateway.example.internal",
        upstreamsClaim: "mcp_upstreams",
      },
      delegation: { adapters: ["self-issued", "keycloak"] },
    });
    await show(list());
    expect((await screen.findByTestId("oauth-state")).textContent).toBe("on");
    expect(await screen.findByText("https://auth.example.internal/realms/ops")).toBeTruthy();
    expect(screen.getByTestId("delegation-adapters").textContent).toBe("self-issued, keycloak");
  });
});

describe("form helpers", () => {
  it("an edit of a file server sends only what the editor changed", () => {
    const form = { ...formFromUpstream(fileUp), policy: "allowList" as const };
    const r = fieldsFromUpstreamForm(form, fileUp);
    expect(r).toEqual({ ok: true, fields: { policy: "allowList" } });
  });

  it("keeps what the record already overrides", () => {
    const r = fieldsFromUpstreamForm(formFromUpstream(appUp), appUp);
    expect(r).toEqual({
      ok: true,
      fields: { url: "http://notes.example.internal/mcp", policy: "all" },
    });
  });

  it("parses header rows and key upstreams", () => {
    expect(parseHeaderRows("X-A = IP_A\n\nX-B=IP_B").headers).toHaveLength(2);
    expect(parseHeaderRows("no equals").error).toMatch(/Row 1/);
    expect(parseKeyUpstreams("wiki, notes wiki").upstreams).toEqual(["wiki", "notes"]);
    expect(parseKeyUpstreams("*").error).toBeNull();
    expect(parseKeyUpstreams("Bad Name").error).toMatch(/not a server name/);
  });

  it("a header with a lower-case variable name is refused", () => {
    const r = fieldsFromUpstreamForm(
      {
        ...formFromUpstream(null),
        name: "a",
        url: "http://a.example.internal",
        headers: "X = lower",
      },
      null,
    );
    expect(r.ok).toBe(false);
  });
});
