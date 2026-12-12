// Spec 060 T013: the tools/list of a deployment WITH storage configured. The existing goldens stay
// as they are; this one pins what storage adds to the agent tool set (list_storage, get_share,
// get_storage_forecast, propose_remount).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createStorageService } from "@infra-plane/core";
import { createDemoMounts } from "@infra-plane/mount-fake";
import { createDemoStorage } from "@infra-plane/storage-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/mcp-tools-list.storage.golden.json",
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
  const demo = createDemoStorage();
  const mounts = createDemoMounts();
  const storage = createStorageService({
    clock: () => new Date(),
    store: createMemoryStore(),
    instances: demo.instances,
    probes: [{ port: mounts.probe }],
    mounts: mounts.mounts.map((m) => ({ ...m })),
  });
  await storage.refreshNow();
  h = await startHarness({ storage });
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
    body: JSON.stringify({ name: "storage-golden" }),
  });
  secret = ((await res.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

describe("tools/list golden with storage", () => {
  it("offers the three read tools and propose_remount", async () => {
    const out = await rpc("tools/list", {});
    const tools = (out.result as { tools: { name: string }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "list_storage",
        "get_share",
        "get_storage_forecast",
        "propose_remount",
      ]),
    );
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });

  it("list_storage answers the instances", async () => {
    const out = await rpc("tools/call", { name: "list_storage", arguments: {} });
    const r = out.result as { isError?: boolean; structuredContent?: unknown };
    expect(r.isError).not.toBe(true);
    expect(JSON.stringify(r.structuredContent)).toContain("nas-a");
  });
});
