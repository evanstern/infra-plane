// Spec 171 T001 (SC5): pins what one fixed gateway call and one `ext.call` write to the audit
// chain and answer with, so moving the gateway into its own package cannot change either. The
// audit hash covers every field of the row; the pinned `computeHash` below is over a row built
// from the exact `AuditInput` the relay hands to the audit service.
import type { McpUpstreamFileEntry } from "@infra-plane/contracts";
import {
  type AuditBody,
  type AuditInput,
  canonicalJson,
  computeHash,
  GENESIS_HASH,
} from "@infra-plane/core";
import {
  createGateway,
  createGatewayUpstreams,
  type GatewayCallerAuthPort,
  type JsonRpcMessage,
  type McpSendResult,
  type McpUpstreamPort,
} from "@infra-plane/gateway";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const upstream: McpUpstreamPort = {
  transport: "http",
  async send(_t, m: JsonRpcMessage): Promise<McpSendResult> {
    if (m.id === undefined) return { kind: "accepted" };
    if (m.method === "tools/list") {
      return {
        kind: "response",
        message: {
          jsonrpc: "2.0",
          id: m.id,
          result: {
            tools: [
              {
                name: "echo",
                description: "echo tool",
                inputSchema: { type: "object", properties: { name: { type: "string" } } },
                annotations: { readOnlyHint: true },
              },
            ],
          },
        },
      };
    }
    return {
      kind: "response",
      message: { jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "hello" }] } },
    };
  },
};

const callerAuth: GatewayCallerAuthPort = {
  kind: "fixed",
  async authenticate() {
    return { ok: true, caller: { id: "key-fixed", name: "fixed", upstreams: ["demo"] } };
  },
};

const rig = () => {
  const inputs: AuditInput[] = [];
  const entry: McpUpstreamFileEntry = {
    name: "demo",
    url: "http://demo.example.internal/mcp",
    policy: "readOnly",
    offered: [{ tool: "echo", effect: "read" }],
  };
  const upstreams = createGatewayUpstreams({
    store: createMemoryStore(),
    clock: () => NOW,
    fileEntries: [entry],
    adapters: { http: upstream },
    readEnv: () => "x",
  });
  const gateway = createGateway({
    callerAuth,
    upstreams,
    adapters: { http: upstream },
    audit: {
      record: async (input: AuditInput) => {
        inputs.push(input);
        return input as never;
      },
    },
    clock: () => NOW,
    readEnv: () => "x",
  });
  return { gateway, inputs };
};

const hashOf = (input: AuditInput): string => {
  const body: AuditBody = {
    id: "audit-fixed",
    version: 1,
    createdAt: NOW,
    seq: 0,
    at: NOW,
    actor: input.actor,
    surface: input.surface,
    tool: input.tool,
    target: input.target ?? null,
    args: input.args ?? {},
    planId: input.planId ?? null,
    outcome: input.outcome,
    reason: input.reason ?? null,
    prevHash: GENESIS_HASH,
  };
  return computeHash(body);
};

describe("gateway pin (spec 171 SC5)", () => {
  it("a fixed tools/call: reply and audit row", async () => {
    const { gateway, inputs } = rig();
    const reply = await gateway.handle({
      httpMethod: "POST",
      authorization: "Bearer x",
      hasSessionCookie: false,
      upstream: "demo",
      body: {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "echo", arguments: { name: "a" } },
      },
    });
    expect(canonicalJson(reply)).toBe(
      '{"body":{"id":7,"jsonrpc":"2.0","result":{"content":[{"text":"hello","type":"text"}]}},"headers":{"cache-control":"no-store"},"status":200}',
    );
    expect(inputs).toHaveLength(1);
    expect(canonicalJson(inputs[0])).toBe(
      '{"actor":{"keyId":"key-fixed","kind":"agent"},"args":{"argsSha256":"d9d719b27480b55cd4918020e7473e716ed3569c8adafe926cf9b10b4f8ef064"},"kind":"change","outcome":"succeeded","reason":null,"surface":"gateway","target":{"durationMs":0,"tool":"echo","upstream":"demo"},"tool":"gateway.tools/call"}',
    );
    expect(hashOf(inputs[0] as AuditInput)).toBe(
      "aeebc46bafbecf28ab609c42ab3a8ffe8a72360f1d663319b2e5ba8080d04ecd",
    );
  });

  it("a fixed ext.call: outcome and audit row", async () => {
    const { gateway, inputs } = rig();
    const out = await gateway.callExt({
      actor: operator,
      surface: "assistant",
      server: "demo",
      tool: "echo",
      arguments: { name: "a" },
      planId: "plan-fixed",
    });
    expect(canonicalJson(out)).toBe(
      '{"ok":true,"rendered":{"isError":false,"kind":"text","notice":null,"text":"hello","truncated":false}}',
    );
    expect(inputs).toHaveLength(1);
    expect(canonicalJson(inputs[0])).toBe(
      '{"actor":{"issuer":"https://idp.test","kind":"operator","subject":"op-1"},"args":{"argsSha256":"d9d719b27480b55cd4918020e7473e716ed3569c8adafe926cf9b10b4f8ef064"},"kind":"change","outcome":"succeeded","planId":"plan-fixed","reason":null,"surface":"gateway","target":{"durationMs":0,"operation":"ext.demo.echo","surface":"assistant","tool":"echo","upstream":"demo"},"tool":"gateway.tools/call"}',
    );
    expect(hashOf(inputs[0] as AuditInput)).toBe(
      "438869b69a4a07386854d8f81879142dd1de8efab2aaa17cb51a6d2e88894531",
    );
  });
});
