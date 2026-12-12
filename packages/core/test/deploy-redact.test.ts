import { describe, expect, it } from "vitest";
import { createDeployRedactor, redactSecretAssignments } from "../src/index.js";

describe("createDeployRedactor", () => {
  it("replaces pattern matches and exact values, longest value first", () => {
    const r = createDeployRedactor({
      patterns: ["tok_[a-z0-9]+"],
      values: ["hunter2-long", "hunter2"],
    });
    expect(r("auth tok_abc123 and hunter2-long and hunter2")).toBe("auth *** and *** and ***");
  });

  it("ignores values too short to be a secret and empty ones", () => {
    const r = createDeployRedactor({ values: ["", "1", "abc"] });
    expect(r("1 abc 123")).toBe("1 abc 123");
  });

  it("escapes regex characters in values", () => {
    const r = createDeployRedactor({ values: ["a.b*c(d)"] });
    expect(r("x a.b*c(d) y aXb*c(d)")).toBe("x *** y aXb*c(d)");
  });

  it("refuses a pattern that is not a regular expression, naming it", () => {
    expect(() => createDeployRedactor({ patterns: ["(unclosed"] })).toThrow(/\(unclosed/);
  });
});

describe("redactSecretAssignments", () => {
  it("hides the literal value of a secret-named assignment, keeping the key", () => {
    const text = [
      "services:",
      "  web:",
      "    environment:",
      "      ADMIN_PASSWORD: hunter2",
      "      - API_TOKEN=abc123",
      "      DB_PASSWORD: ${DB_PASSWORD}",
      "      LOG_LEVEL: debug",
    ].join("\n");
    const out = redactSecretAssignments(text);
    expect(out).toContain("ADMIN_PASSWORD: ***");
    expect(out).toContain("- API_TOKEN=***");
    expect(out).toContain("DB_PASSWORD: ${DB_PASSWORD}");
    expect(out).toContain("LOG_LEVEL: debug");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("abc123");
  });

  it("keeps a diff marker", () => {
    expect(redactSecretAssignments("+      SECRET_KEY: s3cr3t\n-      SECRET_KEY: old-one")).toBe(
      "+      SECRET_KEY: ***\n-      SECRET_KEY: ***",
    );
  });
});
