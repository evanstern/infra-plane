// Spec 078 T013: pass-through tools over HTTP with the demo upstream: /mcp lists `ext_*` tools only
// for a key whose tool set names them and whose upstreams reach the server; a read tool returns an
// untrusted table; a change tool makes a plan; the Settings API turns an offer off; the assistant
// profile lists the offered tools under their server. No network: the upstream is the fake.
import { assistProfileViewSchema } from "@infra-plane/contracts";
import { createFakeMcpUpstream, type FakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let fake: FakeMcpUpstream;
let cookie = "";
let csrf = "";
let rpcId = 0;

const api = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

const mint = async (body: Record<string, unknown>): Promise<string> => {
  const res = await api("POST", "/api/agent-keys", body);
  expect(res.status).toBe(201);
  return ((await res.json()) as { secret: string }).secret;
};

type Result = {
  result?: {
    tools?: { name: string; inputSchema?: Record<string, unknown> }[];
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
  };
  error?: unknown;
};
const mcp = async (key: string, method: string, params?: unknown): Promise<Result> => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) }),
  });
  return (await res.json()) as Result;
};
const names = async (key: string) =>
  ((await mcp(key, "tools/list")).result?.tools ?? []).map((t) => t.name);
const extNames = async (key: string) => (await names(key)).filter((n) => n.startsWith("ext_"));

const keys: Record<string, string> = {};

beforeAll(async () => {
  fake = createFakeMcpUpstream();
  h = await startHarness({ configEnv: { IP_MCP_UPSTREAMS: "fake" }, mcpUpstreamFake: fake });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  keys.both = await mint({ name: "ext-both", upstreams: ["demo"], extTools: ["ext:demo"] });
  keys.upstreamOnly = await mint({ name: "ext-upstream-only", upstreams: ["demo"] });
  keys.toolSetOnly = await mint({ name: "ext-toolset-only", extTools: ["ext:demo"] });
  keys.wild = await mint({ name: "ext-wild", upstreams: ["*"], extTools: ["ext:*"] });
  keys.other = await mint({ name: "ext-other", upstreams: ["demo"], extTools: ["ext:other"] });
});
afterAll(async () => {
  await h.close();
});

describe("/mcp with pass-through tools (US3.1, FR-4)", () => {
  it("lists the offered tools to a key that has both the tool-set entry and the upstream", async () => {
    const got = await extNames(keys.both as string);
    expect(got.sort()).toEqual(["ext_demo_echo", "ext_demo_restart_thing", "ext_demo_stats"]);
    expect((await extNames(keys.wild as string)).sort()).toEqual(got);
    const tool = (await mcp(keys.both as string, "tools/list")).result?.tools?.find(
      (t) => t.name === "ext_demo_echo",
    );
    expect(tool?.inputSchema).toMatchObject({ type: "object", properties: { text: {} } });
  });

  it("lists none to a key without the tool-set entry, without the upstream, or for another server", async () => {
    expect(await extNames(keys.upstreamOnly as string)).toEqual([]);
    expect(await extNames(keys.toolSetOnly as string)).toEqual([]);
    expect(await extNames(keys.other as string)).toEqual([]);
  });

  it("leaves the default tool list unchanged", async () => {
    const plain = await names(keys.upstreamOnly as string);
    const withExt = (await names(keys.both as string)).filter((n) => !n.startsWith("ext_"));
    expect(withExt).toEqual(plain);
    expect(plain).not.toContain("apply_change_ext");
  });

  it("lists none when the operator turns the offers off", async () => {
    const view = (await (await api("GET", "/api/mcp-upstreams")).json()) as {
      upstreams: { name: string; version: number | null; overrides: Record<string, unknown> }[];
    };
    const demo = view.upstreams.find((u) => u.name === "demo");
    const off = await api("PUT", "/api/mcp-upstreams/demo", {
      ...demo?.overrides,
      offered: [],
      expectedVersion: demo?.version ?? null,
    });
    expect(off.status).toBe(200);
    expect(await extNames(keys.both as string)).toEqual([]);
    const back = (await off.json()) as { version: number };
    const on = await api("PUT", "/api/mcp-upstreams/demo", {
      offered: [
        { tool: "stats", effect: "read" },
        { tool: "restart_thing", effect: "change" },
      ],
      expectedVersion: back.version,
    });
    expect(on.status).toBe(200);
    expect((await extNames(keys.both as string)).sort()).toEqual([
      "ext_demo_restart_thing",
      "ext_demo_stats",
    ]);
    // Put the demo offers back as the file has them.
    const reset = await api("DELETE", "/api/mcp-upstreams/demo");
    expect(reset.status).toBe(200);
    expect((await extNames(keys.both as string)).length).toBe(3);
  });
});

describe("calling pass-through tools on /mcp", () => {
  it("a read tool returns an untrusted table and leaves a gateway audit entry with the surface", async () => {
    const before = (await h.audits()).length;
    const out = await mcp(keys.both as string, "tools/call", {
      name: "ext_demo_stats",
      arguments: {},
    });
    expect(out.result?.isError).toBeFalsy();
    expect(out.result?.structuredContent).toMatchObject({
      untrusted: true,
      source: "ext.demo.stats",
      content: { kind: "table", columns: ["counter", "value"] },
    });
    const entries = (await h.audits()).slice(before);
    const gateway = entries.find((e) => e.surface === "gateway");
    expect(gateway).toMatchObject({
      tool: "gateway.tools/call",
      outcome: "succeeded",
      actor: { kind: "agent" },
      target: { upstream: "demo", tool: "stats", surface: "mcp", operation: "ext.demo.stats" },
    });
    expect(entries.filter((e) => e.tool === "ext.demo.stats").map((e) => e.outcome)).toEqual([
      "allowed",
      "succeeded",
    ]);
  });

  it("a change tool makes a plan and the upstream sees nothing (US3.2)", async () => {
    fake.clearCalls();
    const out = await mcp(keys.both as string, "tools/call", {
      name: "ext_demo_restart_thing",
      arguments: { name: "web" },
    });
    expect(out.result?.isError).toBeFalsy();
    expect(out.result?.structuredContent).toMatchObject({ action: "ext.call", status: "pending" });
    expect(fake.calls.some((c) => c.tool === "restart_thing")).toBe(false);
  });

  it("a tool the key does not see is unknown to it", async () => {
    const out = await mcp(keys.upstreamOnly as string, "tools/call", {
      name: "ext_demo_stats",
      arguments: {},
    });
    expect(out.result?.isError === true || out.error !== undefined).toBe(true);
  });
});

describe("the assistant's tool list", () => {
  it("names the server of each offered tool in the profile view", async () => {
    const res = await api("GET", "/api/assist/profiles/base");
    const profile = assistProfileViewSchema.parse(await res.json());
    const ext = profile.tools.filter((t) => t.server !== undefined);
    expect(ext.map((t) => [t.id, t.server, t.effect]).sort()).toEqual([
      ["ext.demo.echo", "demo", "read"],
      ["ext.demo.restart_thing", "demo", "change"],
      ["ext.demo.stats", "demo", "read"],
    ]);
  });
});
