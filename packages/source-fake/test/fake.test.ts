import { describe, expect, it } from "vitest";
import { createFakeSource, startFakeSourceControl } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const seed = [{ id: "a", title: "Alpha", content: "alpha text" }];

describe("source-fake", () => {
  it("bumping a version changes currentVersion", async () => {
    const s = createFakeSource({ name: "s", items: seed });
    const item = await s.fetch("a", soon());
    s.bumpVersion("a");
    expect(await s.currentVersion(item?.ref as never, soon())).toEqual({
      known: true,
      version: "v2",
    });
  });
  it("down makes search throw Unreachable and currentVersion report unreachable", async () => {
    const s = createFakeSource({ name: "s", items: seed });
    const item = await s.fetch("a", soon());
    s.setDown(true);
    await expect(s.search("alpha", soon())).rejects.toMatchObject({ code: "Unreachable" });
    expect(await s.currentVersion(item?.ref as never, soon())).toEqual({
      known: false,
      reason: "unreachable",
    });
  });
  it("a removed item is gone", async () => {
    const s = createFakeSource({ name: "s", items: seed });
    const item = await s.fetch("a", soon());
    s.removeItem("a");
    expect(await s.currentVersion(item?.ref as never, soon())).toEqual({
      known: false,
      reason: "gone",
    });
  });
  it("the control port bumps and degrades", async () => {
    const s = createFakeSource({ name: "s", items: seed });
    const c = await startFakeSourceControl(s, 0);
    const post = (p: string) => fetch(`http://127.0.0.1:${c.port}${p}`, { method: "POST" });
    expect((await post("/items/a/bump")).status).toBe(204);
    expect((await post("/items/zz/bump")).status).toBe(404);
    expect((await post("/down")).status).toBe(204);
    await expect(s.search("alpha", soon())).rejects.toMatchObject({ code: "Unreachable" });
    expect((await post("/up")).status).toBe(204);
    expect(await s.search("alpha", soon())).toHaveLength(1);
    await c.close();
  });
});
