// Spec 132 / ADR-0100: the knowledge graph names its entity as `focus`; no focus is estate-wide.
import { describe, expect, it } from "vitest";
import { resourceOfPath } from "../src/auth/authorize.js";

const q = (s: string) => new URLSearchParams(s);

describe("resourceOfPath for /knowledge-graph", () => {
  it("maps focus to the entity, as /dependencies maps entity", () => {
    expect(resourceOfPath("/knowledge-graph", q("focus=vm:101&depth=1"))).toBe("vm:101");
    expect(resourceOfPath("/knowledge-graph", q("focus=service:emby"))).toBe("service:emby");
    expect(resourceOfPath("/dependencies", q("entity=vm:101"))).toBe("vm:101");
  });

  it("is estate-wide without a focus, and ignores `entity` and a malformed focus", () => {
    expect(resourceOfPath("/knowledge-graph", q(""))).toBeNull();
    expect(resourceOfPath("/knowledge-graph", q("entity=vm:101"))).toBeNull();
    expect(resourceOfPath("/knowledge-graph", q("focus=nonsense"))).toBeNull();
  });

  it("does not read focus on another path", () => {
    expect(resourceOfPath("/timeline", q("focus=vm:101"))).toBeNull();
  });
});
