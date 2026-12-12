import type { LogQuery } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { compileLogsQL, createVictoriaLogsSource } from "../src/index.js";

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

describe("LogsQL compile", () => {
  it("compiles an empty query to match-all", () => {
    expect(compileLogsQL(q())).toBe("*");
  });

  it("compiles one selector to a field filter and several groups to a parenthesised or", () => {
    expect(compileLogsQL(q({ selectors: [[{ label: "host", value: "docker-example-01" }]] }))).toBe(
      'host:="docker-example-01"',
    );
    expect(
      compileLogsQL(
        q({
          selectors: [[{ label: "host", value: "a" }], [{ label: "container_name", value: "b" }]],
        }),
      ),
    ).toBe('(host:="a" or container_name:="b")');
    expect(compileLogsQL(q({ selectors: [[], []] }))).toBe("*");
  });

  it("ANDs the selectors of one group and parenthesises each multi-selector group", () => {
    expect(
      compileLogsQL(
        q({
          selectors: [
            [
              { label: "host", value: "a" },
              { label: "container_name", value: "b" },
            ],
          ],
        }),
      ),
    ).toBe('(host:="a" container_name:="b")');
    expect(
      compileLogsQL(
        q({
          selectors: [
            [
              { label: "host", value: "a" },
              { label: "container_name", value: "b" },
            ],
            [{ label: "host", value: "c" }],
          ],
          terms: ["x"],
        }),
      ),
    ).toBe('((host:="a" container_name:="b") or host:="c") "x"');
  });

  it("compiles terms to phrases, excluded terms to negations and the level to a field filter", () => {
    expect(
      compileLogsQL(
        q({
          selectors: [[{ label: "compose_project", value: "shop" }]],
          terms: ["error", "timed out"],
          excludeTerms: ["healthcheck"],
          level: "warn",
        }),
      ),
    ).toBe('compose_project:="shop" "error" "timed out" -"healthcheck" level:="warn"');
  });

  it("quotes operators and escapes quotes, backslashes and newlines", () => {
    expect(compileLogsQL(q({ terms: ["or", 'say "hi"', "a\\b", "x\ny"] }))).toBe(
      '"or" "say \\"hi\\"" "a\\\\b" "x\\ny"',
    );
    expect(compileLogsQL(q({ selectors: [[{ label: "a b", value: 'v"1' }]] }))).toBe(
      '"a b":="v\\"1"',
    );
  });

  it("uses a configured level field and ignores blank terms", () => {
    expect(compileLogsQL(q({ level: "error", terms: ["", "x"] }), { levelField: "severity" })).toBe(
      '"x" severity:="error"',
    );
  });

  it("is what the source's compile returns, with no time range or pipes", () => {
    const src = createVictoriaLogsSource({ name: "l", baseUrl: "http://logs.example.internal" });
    const query = q({ terms: ["error"], level: "error" });
    expect(src.compile(query)).toBe(compileLogsQL(query));
    expect(src.compile(query)).not.toContain("|");
  });

  it("declares LogsQL and the configured retention", () => {
    const src = createVictoriaLogsSource({
      name: "l",
      baseUrl: "http://logs.example.internal",
      retentionDays: 14,
    });
    expect(src.capabilities()).toEqual({
      nativeQuery: true,
      language: "LogsQL",
      retentionDays: 14,
      labels: true,
    });
    expect(
      createVictoriaLogsSource({
        name: "l",
        baseUrl: "http://logs.example.internal",
      }).capabilities().retentionDays,
    ).toBeNull();
  });
});
