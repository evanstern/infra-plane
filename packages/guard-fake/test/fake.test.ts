import { describe, expect, it } from "vitest";
import { createFakeGuard, FAKE_BLOCK_MARKER, FAKE_FLAG_MARKER } from "../src/index.js";

const req = (text: string) => ({
  stage: "tool_result" as const,
  text,
  origin: { kind: "tool" as const, id: "ext.demo-web.search" },
});

describe("guard-fake", () => {
  it("blocks on the block marker and maps its span", async () => {
    const g = createFakeGuard();
    const v = await g.check(req(`a ${FAKE_BLOCK_MARKER} b`));
    expect(v.decision).toBe("block");
    expect(v.spans).toEqual([{ start: 2, end: 2 + FAKE_BLOCK_MARKER.length, code: "fake-block" }]);
  });

  it("block wins over flag", async () => {
    const g = createFakeGuard();
    const v = await g.check(req(`${FAKE_FLAG_MARKER} ${FAKE_BLOCK_MARKER}`));
    expect(v.decision).toBe("block");
  });

  it("records calls and can be made to fail", async () => {
    const g = createFakeGuard();
    await g.check(req("one"));
    expect(g.calls).toHaveLength(1);
    g.failWith(new Error("down"));
    await expect(g.check(req("two"))).rejects.toThrow("down");
    g.failWith(null);
    expect((await g.check(req("three"))).decision).toBe("pass");
  });
});
