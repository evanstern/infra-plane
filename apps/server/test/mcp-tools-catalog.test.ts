// Spec 046 T009: the tools/list of a deployment WITH a service catalog. The existing golden
// (mcp-tools-list.golden.json, no catalog) stays untouched; this one pins what a catalog adds:
// list_services, get_service and get_coverage. update_service is operator only, so an agent key
// never sees it (D16).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import { createCatalogService } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCoverage } from "../src/catalog-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/mcp-tools-list.catalog.golden.json",
);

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
  const clock = () => new Date();
  const catalog = createCatalogService(
    createFileCatalog({ name: "demo", path: null, seed: demoCatalogEntries(), clock }),
    { clock },
  );
  h = await startHarness({ catalog, coverage: buildCoverage(catalog, { clock }) });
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
    body: JSON.stringify({ name: "catalog-golden" }),
  });
  secret = ((await res.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

describe("tools/list golden with a catalog", () => {
  it("offers the three read tools and never update_service", async () => {
    const out = await rpc("tools/list", {});
    const tools = (out.result as { tools: { name: string }[] }).tools;
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_services", "get_service", "get_coverage"]));
    expect(names).not.toContain("update_service");
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });

  it("list_services answers the demo catalog", async () => {
    const out = await rpc("tools/call", { name: "list_services", arguments: {} });
    const r = out.result as { structuredContent?: { entries: { name: string }[] } };
    expect(r.structuredContent?.entries.map((e) => e.name).sort()).toEqual([
      "dns",
      "proxy",
      "scratch",
      "shop",
    ]);
  });
});
