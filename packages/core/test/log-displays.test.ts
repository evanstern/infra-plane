// Spec 061 T014: the log block and the count chart of query_logs and count_logs, and the report
// link "Open full size" carries (the block's own query).
import { logQueryFromSearch } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { countLogsDisplay, queryLogsDisplay } from "../src/app/operations/displays.js";
import { untrusted } from "../src/app/operations/untrusted.js";

const lines = [
  { at: "2026-12-12T02:00:02.000Z", entity: "vm:9001", level: "error", text: "boom 2" },
  { at: "2026-12-12T02:00:01.000Z", entity: null, level: null, text: "boom 1" },
];

describe("query_logs display", () => {
  it("projects the untrusted envelope's lines oldest first, as a log block", () => {
    const out = queryLogsDisplay.project(untrusted("log store x", { lines, more: false }), {});
    expect(out.payload).toEqual({
      lines: [
        { at: "2026-12-12T02:00:01.000Z", text: "boom 1" },
        { at: "2026-12-12T02:00:02.000Z", text: "boom 2" },
      ],
    });
    expect(out.cap).toBeNull();
    expect(out.fallbackText).toContain("boom 2");
  });

  it("opens the report with the block's query", () => {
    const input = { entities: ["vm:9001"], terms: ["boom"], window: "24h" as const };
    const href = queryLogsDisplay.openFullSize?.(input, {});
    expect(href?.startsWith("/estate/reports/logs?")).toBe(true);
    expect(logQueryFromSearch(href?.split("?")[1] ?? "")).toEqual(input);
  });
});

describe("count_logs display", () => {
  it("projects the buckets as a chart with the newest count as text", () => {
    const out = countLogsDisplay.project(
      {
        stepSec: 3600,
        buckets: [
          { at: "2026-12-12T00:00:00.000Z", count: 3 },
          { at: "2026-12-12T01:00:00.000Z", count: 9 },
        ],
        native: null,
        readAt: "2026-12-12T02:00:00.000Z",
      },
      {},
    );
    expect(out.payload).toMatchObject({
      series: [
        {
          points: [
            { t: "2026-12-12T00:00:00.000Z", v: 3 },
            { t: "2026-12-12T01:00:00.000Z", v: 9 },
          ],
        },
      ],
      unit: "lines",
      lastValueText: "9 lines",
    });
  });

  it("opens the report with the same filters", () => {
    expect(countLogsDisplay.openFullSize?.({ terms: ["x"], stepSec: 60 }, {})).toBe(
      "/estate/reports/logs?term=x",
    );
  });
});
