// Spec 048 T003: the tools/list of a deployment WITH host hygiene. The existing goldens
// (mcp-tools-list.golden.json and the catalog one) stay untouched, because the two hygiene tools
// need a configured hygiene source and are left out without one (ADR-0022 point 4); this golden
// pins what hygiene adds: get_host_hygiene and list_host_hygiene, read only, nothing else.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDemoHostFacts } from "@infra-plane/host-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

// The base golden is taken with a document source, so it lists the knowledge tools (spec 120); this harness has none.
const NO_KNOWLEDGE = (t: { name: string }): boolean =>
  t.name !== "knowledge_search" && t.name !== "knowledge_fetch";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const GOLDEN = join(FIXTURES, "mcp-tools-list.hygiene.golden.json");
const BASE = join(FIXTURES, "mcp-tools-list.golden.json");

interface Tool {
  name: string;
  annotations?: { readOnlyHint?: boolean };
}

let h: Harness;
let secret: string;
let rpcId = 0;

const rpc = async (method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

beforeAll(async () => {
  h = await startHarness({ hygienePort: createDemoHostFacts() });
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "hygiene-golden" }),
  });
  secret = ((await res.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

describe("tools/list golden with host hygiene", () => {
  it("adds exactly get_host_hygiene, host_access_list and list_host_hygiene to the base list, all read only", async () => {
    const out = await rpc("tools/list", {});
    const tools = (out.result as { tools: Tool[] }).tools;
    const base = (JSON.parse(readFileSync(BASE, "utf8")) as Tool[]).filter(NO_KNOWLEDGE);
    const added = tools.map((t) => t.name).filter((n) => !base.some((b) => b.name === n));
    expect(added.sort()).toEqual(["get_host_hygiene", "host_access_list", "list_host_hygiene"]);
    for (const t of tools.filter((x) => added.includes(x.name))) {
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
    expect(tools.filter((t) => base.some((b) => b.name === t.name))).toEqual(base);
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });

  it("list_host_hygiene and get_host_hygiene answer over MCP", async () => {
    const list = await rpc("tools/call", { name: "list_host_hygiene", arguments: {} });
    const r = list.result as { structuredContent?: { configured: boolean; rows: unknown[] } };
    expect(r.structuredContent?.configured).toBe(true);
    expect(r.structuredContent?.rows).toHaveLength(4);
    const one = await rpc("tools/call", {
      name: "get_host_hygiene",
      arguments: { entity: "vm:9001" },
    });
    expect(
      (one.result as { structuredContent?: { entity: string } }).structuredContent?.entity,
    ).toBe("vm:9001");
  });
});
