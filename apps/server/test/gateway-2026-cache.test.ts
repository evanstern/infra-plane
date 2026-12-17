// Spec 175 T007: cache fields on relayed 2026-07-28 lists.
import { describe, expect, it } from "vitest";
import { modernRpc, resultOf, rpc, setup2026 } from "./gateway-2026-support.js";

describe("T007: cache fields on relayed lists (D7)", () => {
  it("forces cacheScope private and caps ttlMs at the gateway's tool cache TTL", async () => {
    const t = await setup2026();
    // The stub's upstream says public and 300 000 ms.
    const r = resultOf(await t.call(modernRpc(1, "tools/list")));
    expect(r.cacheScope).toBe("private");
    expect(r.ttlMs).toBe(60_000);
    expect(r.resultType).toBe("complete");
  });

  it("keeps a shorter upstream ttlMs, and treats a missing one as 0", async () => {
    const t = await setup2026();
    t.stub.script = (m) =>
      m.method === "tools/list"
        ? { result: { resultType: "complete", tools: [], ttlMs: 5000, cacheScope: "public" } }
        : undefined;
    expect(resultOf(await t.call(modernRpc(1, "tools/list"))).ttlMs).toBe(5000);
    t.stub.script = (m) =>
      m.method === "tools/list" ? { result: { resultType: "complete", tools: [] } } : undefined;
    const r = resultOf(await t.call(modernRpc(2, "tools/list")));
    expect(r.ttlMs).toBe(0);
    expect(r.cacheScope).toBe("private");
  });

  it("server/discover is private and capped too", async () => {
    const t = await setup2026();
    t.stub.script = (m) =>
      m.method === "server/discover" && m.id !== "gateway-probe"
        ? {
            result: {
              resultType: "complete",
              supportedVersions: ["2026-07-28"],
              capabilities: {},
              ttlMs: 3_600_000,
              cacheScope: "public",
            },
          }
        : undefined;
    const r = resultOf(await t.call(modernRpc(1, "server/discover")));
    expect(r).toMatchObject({ ttlMs: 60_000, cacheScope: "private" });
  });

  it("a 2025 list result is relayed without cache fields", async () => {
    const t = await setup2026();
    t.stub.era = "2025";
    const r = resultOf(await t.call(rpc(1, "tools/list")));
    expect(r).not.toHaveProperty("ttlMs");
    expect(r).not.toHaveProperty("cacheScope");
  });

  it("the tools are still filtered by policy beside the cache fields", async () => {
    const t = await setup2026();
    const r = resultOf(await t.call(modernRpc(1, "tools/list")));
    expect((r.tools as { name: string }[]).map((x) => x.name)).toEqual(["echo", "stats"]);
  });
});
