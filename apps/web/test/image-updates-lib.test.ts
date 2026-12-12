// Spec 075 T012: the pure helpers of the Updates page and the stack section.
import { describe, expect, it } from "vitest";
import {
  filterUpdates,
  groupByStack,
  safeHref,
  sourceWord,
  stacksOf,
  typeWord,
  updatesForStack,
} from "../app/lib/image-updates";
import { finding, MAJOR, MINOR, PATCH, source } from "./image-updates-fixtures";

describe("image updates helpers", () => {
  it("names the stacks an update uses once each, as host/stack", () => {
    const f = finding({
      uses: [
        { host: "h", stack: "a", unit: "x", file: "a/compose.yaml", line: 1 },
        { host: "h", stack: "a", unit: "y", file: "a/compose.yaml", line: 2 },
        { host: "h", stack: "b", unit: "z", file: "b/compose.yaml", line: 1 },
      ],
    });
    expect(stacksOf(f)).toEqual(["h/a", "h/b"]);
  });

  it("groups by stack in name order, an update under each stack it uses, major first", () => {
    const groups = groupByStack([PATCH, MINOR, MAJOR]);
    expect(groups.map((g) => g.key)).toEqual(["docker-example-01/proxy", "docker-example-01/shop"]);
    expect(groups[1]?.findings.map((f) => f.updateType)).toEqual(["major", "patch"]);
  });

  it("puts an update that no declared stack uses in its own group, last", () => {
    const groups = groupByStack([finding({ uses: [] }), MINOR]);
    expect(groups.map((g) => g.key)).toEqual(["docker-example-01/proxy", ""]);
  });

  it("filters by update type and source", () => {
    const all = [MAJOR, MINOR, finding({ id: "x@1", sourceIds: ["bot"], updateType: "patch" })];
    expect(filterUpdates(all, { type: "major", source: "" }).map((f) => f.id)).toEqual([MAJOR.id]);
    expect(filterUpdates(all, { type: "", source: "bot" }).map((f) => f.id)).toEqual(["x@1"]);
    expect(filterUpdates(all, { type: "", source: "" })).toHaveLength(3);
  });

  it("selects the updates of one stack", () => {
    expect(updatesForStack([MAJOR, MINOR, PATCH], "docker-example-01", "shop")).toHaveLength(2);
    expect(updatesForStack([MAJOR], "docker-example-01", "other")).toEqual([]);
  });

  it("words the type, with 'needs care' for a major a source set apart", () => {
    expect(typeWord(MAJOR)).toBe("major");
    expect(typeWord(finding({ needsCare: true }))).toBe("major (needs care)");
  });

  it("words a source's state with its error word and staleness", () => {
    expect(sourceWord(source())).toBe("read");
    expect(sourceWord(source({ state: "failed", error: "unreachable" }))).toBe(
      "failed: unreachable",
    );
    expect(sourceWord(source({ state: "failed", error: "timeout", stale: true }))).toBe(
      "failed: timeout (last result kept)",
    );
  });

  it("links only http and https addresses", () => {
    expect(safeHref("https://notes.example.internal/x")).toBe("https://notes.example.internal/x");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref(null)).toBeNull();
  });
});
