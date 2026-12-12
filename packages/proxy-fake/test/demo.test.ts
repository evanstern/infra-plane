import { describe, expect, it } from "vitest";
import { createDemoProxy, DEMO_ROUTES } from "../src/index.js";

describe("demo proxy", () => {
  it("shows one changed, one missing, one in sync and one extra route", async () => {
    const p = createDemoProxy();
    const live = new Map(
      (await p.listLive(new Date(Date.now() + 5000))).map((f) => [f.name, f.content]),
    );
    const state = DEMO_ROUTES.map((r) => {
      const want = p.render([r])[0]?.content;
      const have = live.get(r.name);
      return [r.name, have === undefined ? "missing" : have === want ? "in-sync" : "changed"];
    });
    expect(state).toEqual([
      ["shop", "changed"],
      ["wiki", "missing"],
      ["docs", "in-sync"],
    ]);
    expect([...live.keys()].filter((n) => !DEMO_ROUTES.some((r) => r.name === n))).toEqual([
      "legacy",
    ]);
  });

  it("can be told to fail a read and an item", async () => {
    const p = createDemoProxy();
    p.failReads("unreachable");
    await expect(p.listLive(new Date(Date.now() + 5000))).rejects.toMatchObject({
      word: "unreachable",
    });
    await expect(p.listLive(new Date(Date.now() + 5000))).resolves.toHaveLength(3);
  });
});
