import { describe, expect, it } from "vitest";
import { logQueryFromSearch, logReportPath } from "../src/logs-url.js";

describe("log report address", () => {
  it("round-trips a query", () => {
    const q = {
      entities: ["stack:docker-example-01/shop", "vm:9001"],
      terms: ["error", "connection refused"],
      exclude: ["healthcheck"],
      level: "error" as const,
      window: "24h" as const,
    };
    const path = logReportPath(q);
    expect(path.startsWith("/estate/reports/logs?")).toBe(true);
    expect(logQueryFromSearch(path.split("?")[1] ?? "")).toEqual(q);
  });

  it("an empty query is the bare report; from and to win over a window", () => {
    expect(logReportPath({})).toBe("/estate/reports/logs");
    const q = logQueryFromSearch("from=2026-12-12T02:00:00.000Z&window=1h");
    expect(q).toEqual({ from: "2026-12-12T02:00:00.000Z" });
  });

  it("drops malformed values", () => {
    expect(logQueryFromSearch("level=fatal&window=3y&from=nope&term=")).toEqual({});
  });
});
