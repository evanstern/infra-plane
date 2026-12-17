// Spec 175 T003 and T004: the 2026-07-28 request headers are checked against the body, and each
// era has its own method allow-list.
import { MCP_RPC_CODES } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { errorOf, modernRpc, resultOf, rpc, setup2026 } from "./gateway-2026-support.js";

describe("T003: header check on 2026-era POSTs (D3)", () => {
  it("a request whose headers match the body is relayed", async () => {
    const t = await setup2026();
    const r = await t.call(modernRpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(r.status).toBe(200);
    expect(resultOf(r).resultType).toBe("complete");
  });

  it("a different Mcp-Method is -32020 with the gateway envelope, audited as refused", async () => {
    const t = await setup2026();
    const r = await t.call(modernRpc(2, "tools/list"), { headers: { mcpMethod: "tools/call" } });
    expect(r.status).toBe(400);
    expect(errorOf(r).code).toBe(MCP_RPC_CODES.headerMismatch);
    expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.header_mismatch" } });
    expect(t.stub.methods()).toEqual([]);
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({
      tool: "gateway.tools/list",
      outcome: "refused",
      reason: "gateway.header_mismatch",
    });
  });

  it("a missing or different Mcp-Name on tools/call is -32020", async () => {
    const t = await setup2026();
    const body = modernRpc(3, "tools/call", { name: "echo", arguments: {} });
    for (const mcpName of [null, "stats"]) {
      const r = await t.call(body, { headers: { mcpName } });
      expect(errorOf(r).code).toBe(MCP_RPC_CODES.headerMismatch);
    }
    expect(t.stub.methods()).toEqual([]);
  });

  it("Mcp-Name may be base64 sentinel encoded", async () => {
    const t = await setup2026();
    const enc = `=?base64?${Buffer.from("echo", "utf8").toString("base64")}?=`;
    const r = await t.call(modernRpc(4, "tools/call", { name: "echo", arguments: {} }), {
      headers: { mcpName: enc },
    });
    expect(r.status).toBe(200);
    const bad = `=?base64?${Buffer.from("stats", "utf8").toString("base64")}?=`;
    const r2 = await t.call(modernRpc(5, "tools/call", { name: "echo", arguments: {} }), {
      headers: { mcpName: bad },
    });
    expect(errorOf(r2).code).toBe(MCP_RPC_CODES.headerMismatch);
  });

  it("the protocol version header must equal the version in _meta", async () => {
    const t = await setup2026();
    for (const protocolVersion of [null, "2025-06-18"]) {
      const r = await t.call(modernRpc(6, "tools/list"), { headers: { protocolVersion } });
      expect(errorOf(r).code).toBe(MCP_RPC_CODES.headerMismatch);
    }
  });

  it("a 2026 header over a body with no 2026 _meta is the same disagreement", async () => {
    const t = await setup2026();
    const r = await t.call(rpc(7, "tools/list"), {
      headers: { protocolVersion: "2026-07-28", mcpMethod: "tools/list" },
    });
    expect(errorOf(r).code).toBe(MCP_RPC_CODES.headerMismatch);
  });

  it("a 2025-era request is not header-checked at all", async () => {
    const t = await setup2026();
    const r = await t.call(rpc(8, "tools/list"), { headers: { mcpMethod: "anything" } });
    expect(r.status).toBe(200);
  });
});

describe("T004: method allow-list per era (D4)", () => {
  it("relays server/discover, tools/list and tools/call to a 2026 caller", async () => {
    const t = await setup2026();
    expect(resultOf(await t.call(modernRpc(1, "server/discover"))).supportedVersions).toEqual([
      "2026-07-28",
    ]);
    expect(resultOf(await t.call(modernRpc(2, "tools/list"))).tools).toHaveLength(2);
    expect((await t.call(modernRpc(3, "tools/call", { name: "echo" }))).status).toBe(200);
  });

  it("refuses ping, initialize, resources/list and subscriptions/listen with -32601 and 404", async () => {
    const t = await setup2026();
    for (const method of ["ping", "initialize", "resources/list", "subscriptions/listen"]) {
      const r = await t.call(modernRpc(4, method));
      expect(r.status, method).toBe(404);
      expect(errorOf(r).code).toBe(MCP_RPC_CODES.methodNotFound);
      expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.method_not_allowed" } });
    }
    expect(t.stub.methods()).toEqual([]);
  });

  it("the 2025 list is unchanged: ping and resources/list pass, tasks/get does not", async () => {
    const t = await setup2026();
    expect((await t.call(rpc(5, "ping"))).status).toBe(200);
    expect((await t.call(rpc(6, "resources/list"))).status).toBe(200);
    const r = await t.call(rpc(7, "tasks/get", { taskId: "t" }));
    expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.method_not_allowed" } });
  });

  it("tasks/get needs the upstream to advertise the Tasks extension", async () => {
    const t = await setup2026();
    t.stub.tasks = false;
    const r = await t.call(modernRpc(8, "tasks/get", { taskId: "t1" }));
    expect(r.status).toBe(404);
    expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.method_not_allowed" } });
  });

  it("an unknown protocol version is -32022 with the supported versions", async () => {
    const t = await setup2026();
    const r = await t.call(
      modernRpc(9, "tools/list", {}, { "io.modelcontextprotocol/protocolVersion": "2099-01-01" }),
      {
        headers: { protocolVersion: "2099-01-01" },
      },
    );
    expect(r.status).toBe(400);
    expect(errorOf(r).code).toBe(MCP_RPC_CODES.unsupportedProtocolVersion);
    expect(errorOf(r).data).toMatchObject({ requested: "2099-01-01" });
    expect((errorOf(r).data.supported as string[]).includes("2026-07-28")).toBe(true);
  });

  it("a 2026 request to a 2025 upstream is -32022 listing the 2025 versions", async () => {
    const t = await setup2026();
    t.stub.era = "2025";
    const r = await t.call(modernRpc(10, "tools/list"));
    expect(r.status).toBe(400);
    expect(errorOf(r).code).toBe(MCP_RPC_CODES.unsupportedProtocolVersion);
    expect(errorOf(r).data.supported).toContain("2025-11-25");
    expect(errorOf(r).data.supported).not.toContain("2026-07-28");
    // The 2025 caller is served by the same upstream as before.
    expect((await t.call(rpc(11, "tools/list"))).status).toBe(200);
  });
});
