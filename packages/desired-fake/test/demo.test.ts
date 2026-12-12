import { describe, expect, it } from "vitest";
import { createDemoDesiredState, createFakeDesiredState } from "../src/index.js";

describe("createFakeDesiredState", () => {
  it("can be changed out of band like a commit to the repository", async () => {
    const f = createFakeDesiredState({ id: "r", stacks: [] });
    expect((await f.list()).stacks).toEqual([]);
    f.setStacks([{ host: "h", stack: "s", units: [{ name: "u", image: "i:1" }] }]);
    const { stacks } = await f.list();
    expect(stacks).toHaveLength(1);
    expect(stacks[0]).toMatchObject({
      sourceId: "r",
      host: "h",
      stack: "s",
      file: "s/compose.yaml",
    });
    expect(stacks[0]?.units[0]).toMatchObject({ name: "u", image: "i:1", line: null });
  });

  it("does not let a caller change what it listed", async () => {
    const f = createFakeDesiredState({
      id: "r",
      stacks: [{ host: "h", stack: "s", units: [{ name: "u", image: "i:1" }] }],
    });
    const first = await f.list();
    (first.stacks as unknown[]).length = 0;
    expect((await f.list()).stacks).toHaveLength(1);
  });
});

describe("createDemoDesiredState", () => {
  it("declares the demo stacks with one image bumped, one unit left out and one stack undeclared", async () => {
    const { stacks, issues } = await createDemoDesiredState().list();
    expect(issues).toEqual([]);
    const by = Object.fromEntries(
      stacks.map((s) => [`${s.host}/${s.stack}`, s.units.map((u) => `${u.name}=${u.image}`)]),
    );
    expect(Object.keys(by).sort()).toEqual(["docker-example-01/proxy", "docker-example-01/shop"]);
    // The proxy's image is declared at a newer tag than the one running.
    expect(by["docker-example-01/proxy"]).toEqual([
      "edge=registry.example.internal/mirror/caddy:2.7",
    ]);
    // The shop declares web and worker; the cache runs without a declaration.
    expect(by["docker-example-01/shop"]).toEqual([
      "web=registry.example.internal/shop/web:4.2.0",
      "worker=registry.example.internal/shop/worker:4.2.0",
    ]);
  });
});

describe("demo shop revisions (spec 058)", () => {
  it("serves two revisions of the shop, the second current", async () => {
    const { createDemoDesiredState, DEMO_SHOP_REVISIONS } = await import("../src/index.js");
    const d = createDemoDesiredState();
    const ref = { host: "docker-example-01", stack: "shop" };
    expect((await d.revision(ref)).revision).toBe(DEMO_SHOP_REVISIONS.second);
    const old = await d.files(ref, DEMO_SHOP_REVISIONS.first);
    expect(old[0]?.content).toContain("web:4.1.0");
    const now = await d.files(ref, DEMO_SHOP_REVISIONS.second);
    expect(now[0]?.content).toContain("web:4.2.0");
  });
});

describe("the demo's deployable stacks (spec 058)", () => {
  it("serves two revisions of the shop and the proxy; the last is the declared one", async () => {
    const d = createDemoDesiredState();
    for (const [stack, first, second] of [
      ["shop", "demo-shop-rev-1", "demo-shop-rev-2"],
      ["proxy", "demo-proxy-rev-1", "demo-proxy-rev-2"],
    ] as const) {
      const ref = { host: "docker-example-01", stack };
      expect((await d.revision(ref)).revision).toBe(second);
      expect((await d.files(ref, first))[0]?.content).not.toEqual(
        (await d.files(ref, second))[0]?.content,
      );
    }
  });
});
