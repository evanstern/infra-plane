// Spec 077 T006: the upstream registry: layering of the file and the app's records with the source
// of each field, disable and reset, header status at use, Check, and that no header value appears.
import { randomBytes } from "node:crypto";
import type { McpUpstreamFileEntry } from "@infra-plane/contracts";
import { createGatewayUpstreams, GatewayError } from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const SENTINEL = `sentinel-${randomBytes(18).toString("hex")}`;

const fileEntry: McpUpstreamFileEntry = {
  name: "wiki",
  url: "http://wiki.example.internal/mcp",
  description: "Wiki tools",
  headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_MCP_WIKI_TOKEN" } }],
  policy: "readOnly",
};

const setup = (env: Record<string, string | undefined> = {}, files = [fileEntry]) => {
  const store = createMemoryStore();
  const stub = createStubMcpUpstream([
    { name: "search", readOnlyHint: true },
    { name: "delete_page", readOnlyHint: false },
    { name: "mystery" },
  ]);
  const changed: string[] = [];
  const service = createGatewayUpstreams({
    store,
    clock: () => NOW,
    fileEntries: files,
    adapters: { http: stub },
    readEnv: (n) => env[n],
    onChanged: (n) => changed.push(n),
  });
  return { store, stub, service, changed };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return e instanceof GatewayError ? e.code : "other";
  }
  return "none";
};

describe("layering", () => {
  it("a file server shows the file's fields with source file and defaults with none", async () => {
    const { service } = setup({ IP_MCP_WIKI_TOKEN: SENTINEL });
    const list = await service.list();
    expect(list.mode).toBe("http");
    const w = list.upstreams[0];
    expect(w).toMatchObject({
      name: "wiki",
      origin: "file",
      version: null,
      transport: "http",
      enabled: true,
      policy: "readOnly",
      timeoutMs: 15000,
      status: "ok",
      toolCount: null,
      lastCheck: null,
      sources: { url: "file", policy: "file", headers: "file", timeoutMs: null, enabled: "file" },
    });
    expect(w?.headers).toEqual([
      {
        name: "Authorization",
        valueRef: { kind: "env", name: "IP_MCP_WIKI_TOKEN" },
        status: "set",
      },
    ]);
  });

  it("an app override wins per field; the other fields stay the file's", async () => {
    const { service, changed } = setup({ IP_MCP_WIKI_TOKEN: "x" });
    const v = await service.set(
      operator,
      "wiki",
      { url: "http://wiki2.example.internal/mcp" },
      null,
    );
    expect(v.url).toBe("http://wiki2.example.internal/mcp");
    expect(v.sources).toMatchObject({ url: "app", description: "file", policy: "file" });
    expect(v.version).toBe(1);
    expect(v.overrides).toEqual({ url: "http://wiki2.example.internal/mcp" });
    expect(changed).toEqual(["wiki"]);
  });

  it("an app-only server needs a URL and has origin app", async () => {
    const { service } = setup();
    expect(await codeOf(service.set(operator, "notes", { description: "x" }, null))).toBe(
      "mcp_upstream.invalid",
    );
    const v = await service.set(
      operator,
      "notes",
      { url: "http://notes.example.internal/mcp", policy: "allowList", allowTools: ["read"] },
      null,
    );
    expect(v).toMatchObject({ origin: "app", policy: "allowList", allowTools: ["read"] });
    expect(v.sources.url).toBe("app");
  });

  it("refuses invalid names, an unknown transport and fields the schema rejects", async () => {
    const { service } = setup();
    const url = "http://n.example.internal/mcp";
    expect(await codeOf(service.set(operator, "Notes", { url }, null))).toBe(
      "mcp_upstream.invalid",
    );
    expect(await codeOf(service.set(operator, "notes", { url, transport: "stdio" }, null))).toBe(
      "mcp_upstream.invalid",
    );
    expect(await codeOf(service.set(operator, "notes", { url: "ftp://x" }, null))).toBe(
      "mcp_upstream.invalid",
    );
    expect(await codeOf(service.set(operator, "notes", { url, timeoutMs: 5 } as never, null))).toBe(
      "mcp_upstream.invalid",
    );
  });

  it("only an operator may write", async () => {
    const { service } = setup();
    expect(await codeOf(service.disable(agent, "wiki"))).toBe("not-operator");
    expect(await codeOf(service.reset(agent, "wiki"))).toBe("not-operator");
  });

  it("disable keeps a file server and enable returns it; reset falls back to the file", async () => {
    const { service } = setup({ IP_MCP_WIKI_TOKEN: "x" });
    const off = await service.disable(operator, "wiki");
    expect(off).toMatchObject({ enabled: false, status: "disabled", origin: "file" });
    expect(off.sources.enabled).toBe("app");
    expect((await service.resolve("wiki"))?.enabled).toBe(false);
    const on = await service.enable(operator, "wiki");
    expect(on.enabled).toBe(true);
    await service.set(operator, "wiki", { policy: "all" }, on.version);
    const r = await service.reset(operator, "wiki");
    expect(r.removed).toEqual({ policy: "all" });
    expect(r.upstream).toMatchObject({ policy: "readOnly", version: null });
  });

  it("resetting an app-only server removes it", async () => {
    const { service } = setup();
    await service.set(operator, "notes", { url: "http://n.example.internal/mcp" }, null);
    const r = await service.reset(operator, "notes");
    expect(r.upstream).toBeNull();
    expect(await service.get("notes")).toBeNull();
    expect(await codeOf(service.reset(operator, "notes"))).toBe("mcp_upstream.not_found");
  });

  it("a stale version is a conflict and a second create is a conflict", async () => {
    const { service } = setup();
    const url = "http://n.example.internal/mcp";
    const v = await service.set(operator, "notes", { url }, null);
    expect(await codeOf(service.set(operator, "notes", { url }, null))).toBe(
      "mcp_upstream.conflict",
    );
    await service.set(operator, "notes", { url, description: "a" }, v.version);
    expect(await codeOf(service.set(operator, "notes", { url }, v.version))).toBe(
      "mcp_upstream.conflict",
    );
    expect(await codeOf(service.disable(operator, "notes", 1))).toBe("mcp_upstream.conflict");
  });

  it("names differing only in case are not two servers", async () => {
    const { service } = setup();
    expect(await service.get("WIKI")).toBeNull();
    expect(await service.resolve("Wiki")).toBeNull();
  });
});

describe("header status", () => {
  it("a missing variable is shown by name and puts the server in header-missing", async () => {
    const { service } = setup({});
    const w = (await service.list()).upstreams[0];
    expect(w?.status).toBe("header-missing:IP_MCP_WIKI_TOKEN");
    expect(w?.headers[0]?.status).toBe("missing");
  });

  it("no view, list or check holds a header value", async () => {
    const { service } = setup({ IP_MCP_WIKI_TOKEN: SENTINEL });
    await service.set(operator, "notes", { url: "http://n.example.internal/mcp" }, null);
    const everything = JSON.stringify([
      await service.list(),
      await service.get("wiki"),
      await service.check("wiki"),
    ]);
    expect(everything).not.toContain(SENTINEL);
  });
});

describe("check", () => {
  it("reports a missing header before connecting", async () => {
    const { service, stub } = setup({});
    const r = await service.check("wiki");
    expect(r).toMatchObject({ result: "header-missing", missingHeaders: ["IP_MCP_WIKI_TOKEN"] });
    expect(stub.received).toHaveLength(0);
    expect((await service.get("wiki"))?.lastCheck).toMatchObject({ result: "header-missing" });
  });

  it("a file entry without a policy gets allowList with no allowed tools", async () => {
    const { policy: _p, ...bare } = fileEntry;
    const { service } = setup({}, [bare]);
    expect(await service.resolve("wiki")).toMatchObject({ policy: "allowList", allowTools: [] });
  });

  it("lists each tool with its annotations and whether the policy allows it", async () => {
    const { service, stub } = setup({ IP_MCP_WIKI_TOKEN: "x" });
    const r = await service.check("wiki");
    expect(r.result).toBe("ok");
    // Spec 175 D9: one `server/discover` probe first; the 2025 stub answers method-not-found.
    expect(stub.methods()).toEqual([
      "server/discover",
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
    expect(stub.received[0]?.target.headers).toEqual({ Authorization: "x" });
    expect(r.tools.map((t) => [t.name, t.readOnlyHint, t.allowed, t.reason])).toEqual([
      ["search", true, true, "read-only"],
      ["delete_page", false, false, "not-read-only"],
      ["mystery", null, false, "not-read-only"],
    ]);
    const after = await service.get("wiki");
    expect(after).toMatchObject({
      toolCount: 3,
      lastCheck: { result: "ok", at: NOW.toISOString() },
    });
  });

  it("shows allowTools and the all policy in the verdict", async () => {
    const { service } = setup({ IP_MCP_WIKI_TOKEN: "x" });
    await service.set(operator, "wiki", { allowTools: ["delete_page"] }, null);
    const r = await service.check("wiki");
    expect(r.tools.find((t) => t.name === "delete_page")).toMatchObject({
      allowed: true,
      reason: "allow-list",
    });
    await service.set(operator, "wiki", { policy: "all", allowTools: [] }, 1);
    expect((await service.check("wiki")).tools.every((t) => t.allowed)).toBe(true);
  });

  it("names unreachable, timeout and error without a header value", async () => {
    const { service, stub } = setup({ IP_MCP_WIKI_TOKEN: SENTINEL });
    for (const code of ["unreachable", "timeout", "error"] as const) {
      stub.failWith = code;
      const r = await service.check("wiki");
      expect(r.result).toBe(code);
      expect(JSON.stringify(r)).not.toContain(SENTINEL);
    }
    stub.failWith = null;
    stub.rpcError = { code: -32000, message: "no" };
    expect((await service.check("wiki")).result).toBe("error");
  });

  it("a disabled server is not contacted", async () => {
    const { service, stub } = setup({ IP_MCP_WIKI_TOKEN: "x" });
    await service.disable(operator, "wiki");
    expect((await service.check("wiki")).result).toBe("disabled");
    expect(stub.received).toHaveLength(0);
    expect(await codeOf(service.check("nope"))).toBe("mcp_upstream.not_found");
  });
});
