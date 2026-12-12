import { type LogQuery, PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { compileLogQL, createLokiSource } from "../src/index.js";

const q = (over: Partial<LogQuery> = {}): LogQuery => ({
  selectors: [],
  terms: [],
  excludeTerms: [],
  level: null,
  from: new Date("2026-12-12T00:00:00.000Z"),
  to: new Date("2026-12-12T01:00:00.000Z"),
  limit: 100,
  ...over,
});
const g = (...pairs: [string, string][]) => pairs.map(([label, value]) => ({ label, value }));

describe("LogQL compile", () => {
  it("compiles an empty selector list to a host regexp matcher", () => {
    expect(compileLogQL(q())).toEqual(['{host=~".+"}']);
    expect(compileLogQL(q(), { hostLabel: "node" })).toEqual(['{node=~".+"}']);
    expect(compileLogQL(q({ selectors: [[], []] }))).toEqual(['{host=~".+"}']);
  });

  it("compiles one group to one stream selector, ANDed labels comma-separated", () => {
    expect(
      compileLogQL(q({ selectors: [g(["host", "docker-example-01"], ["container_name", "web"])] })),
    ).toEqual(['{host="docker-example-01",container_name="web"}']);
  });

  it("compiles several groups to several queries, one per group", () => {
    expect(
      compileLogQL(q({ selectors: [g(["host", "a"], ["container_name", "b"]), g(["host", "c"])] })),
    ).toEqual(['{host="a",container_name="b"}', '{host="c"}']);
  });

  it("adds terms, exclusions and the level as pipeline stages in that order", () => {
    expect(
      compileLogQL(
        q({
          selectors: [g(["compose_project", "shop"])],
          terms: ["error", "timed out"],
          excludeTerms: ["healthcheck"],
          level: "warn",
        }),
      ),
    ).toEqual([
      '{compose_project="shop"} |= "error" |= "timed out" != "healthcheck" | level="warn"',
    ]);
  });

  it("escapes quotes, backslashes and newlines, and ignores blank terms", () => {
    expect(
      compileLogQL(q({ selectors: [g(["host", 'a"b'])], terms: ['say "hi"', "a\\b", "x\ny", ""] })),
    ).toEqual(['{host="a\\"b"} |= "say \\"hi\\"" |= "a\\\\b" |= "x\\ny"']);
  });

  it("uses a configured level label", () => {
    expect(
      compileLogQL(q({ selectors: [g(["host", "a"])], level: "error" }), {
        levelLabel: "severity",
      }),
    ).toEqual(['{host="a"} | severity="error"']);
  });

  it("refuses a label name LogQL cannot take", () => {
    expect(() => compileLogQL(q({ selectors: [g(["a b", "x"])] }))).toThrow(PortError);
  });

  it("compile() shows the first group, with a count of the others", () => {
    const src = createLokiSource({ name: "l", baseUrl: "http://logs.example.internal" });
    expect(src.compile(q({ selectors: [g(["host", "a"])], terms: ["x"] }))).toBe(
      '{host="a"} |= "x"',
    );
    expect(
      src.compile(q({ selectors: [g(["host", "a"]), g(["host", "b"]), g(["host", "c"])] })),
    ).toBe('{host="a"} (+2 more streams)');
    expect(src.compile(q({ terms: ["x"] }))).not.toContain("more streams");
  });

  it("declares LogQL and the configured retention", () => {
    expect(
      createLokiSource({
        name: "l",
        baseUrl: "http://logs.example.internal",
        retentionDays: 14,
      }).capabilities(),
    ).toEqual({ nativeQuery: true, language: "LogQL", retentionDays: 14, labels: true });
    expect(
      createLokiSource({ name: "l", baseUrl: "http://logs.example.internal" }).capabilities()
        .retentionDays,
    ).toBeNull();
  });
});
