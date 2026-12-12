import { describe, expect, it } from "vitest";
import {
  COVERAGE_COLUMNS,
  catalogEntrySchema,
  catalogListSchema,
  catalogPutRequestSchema,
  coverageSchema,
} from "../src/index.js";

const entry = {
  name: "shop",
  displayName: "The shop",
  purpose: "Sells things.",
  placement: { stack: "docker-example-01/shop" },
  docs: [{ title: "Runbook", ref: "akashic:11111111-0000-4000-8000-000000000001" }],
  backup: { expected: "subject", subject: "service:shop" },
  notes: "",
  dependsOn: [],
  version: 1,
  updatedAt: "2026-12-11T10:00:00.000Z",
  updatedBy: null,
  sourceId: null,
};

describe("catalog wire schemas", () => {
  it("accepts an entry and the three placements and null", () => {
    expect(catalogEntrySchema.parse(entry)).toEqual(entry);
    for (const placement of [{ host: "docker-example-01" }, { vmid: 9001 }, null]) {
      expect(catalogEntrySchema.safeParse({ ...entry, placement }).success).toBe(true);
    }
  });

  it("accepts a no-backup expectation and refuses it without a reason", () => {
    const none = { expected: "none", reason: "Rebuilt from source." };
    expect(catalogEntrySchema.safeParse({ ...entry, backup: none }).success).toBe(true);
    expect(
      catalogEntrySchema.safeParse({ ...entry, backup: { expected: "none", reason: "" } }).success,
    ).toBe(false);
  });

  it.each([
    ["bad name", { name: "Shop Web" }],
    ["long purpose", { purpose: "x".repeat(501) }],
    ["long notes", { notes: "x".repeat(2001) }],
    ["too many docs", { docs: Array.from({ length: 21 }, () => ({ title: "t", ref: "r" })) }],
    ["zero version", { version: 0 }],
    ["bad stack", { placement: { stack: "no-slash" } }],
    ["bad subject", { backup: { expected: "subject", subject: "nope" } }],
  ])("refuses %s", (_n, patch) => {
    expect(catalogEntrySchema.safeParse({ ...entry, ...patch }).success).toBe(false);
  });

  it("lists entries with unreadable ones", () => {
    const list = { entries: [entry], unreadable: [{ sourceId: "x1", reason: "no block" }] };
    expect(catalogListSchema.parse(list)).toEqual(list);
  });

  it("takes a put body of the editable fields and an expected version", () => {
    const { version: _v, updatedAt: _u, updatedBy: _b, sourceId: _s, name: _n, ...fields } = entry;
    expect(catalogPutRequestSchema.safeParse({ ...fields, expectedVersion: null }).success).toBe(
      true,
    );
    expect(catalogPutRequestSchema.safeParse({ ...fields, expectedVersion: 3 }).success).toBe(true);
    expect(catalogPutRequestSchema.safeParse(fields).success).toBe(false);
  });

  it("describes coverage", () => {
    const cov = {
      columns: [...COVERAGE_COLUMNS],
      rows: [
        {
          service: "shop",
          displayName: "The shop",
          entity: "service:shop",
          gaps: 1,
          cells: [
            {
              column: "image-pinned",
              family: "coverage",
              state: "gap",
              label: "Image not pinned",
              href: "/estate/services/shop/overview",
              reason: "scratch:latest",
            },
          ],
        },
      ],
      sources: [{ name: "runtime", reachable: true, readAt: "2026-12-11T10:00:00.000Z" }],
    };
    expect(coverageSchema.parse(cov)).toEqual(cov);
    expect(COVERAGE_COLUMNS).toEqual([
      "needs-you",
      "monitored",
      "backed-up",
      "restore-tested",
      "expiry",
      "documented",
      "image-pinned",
      "log-capped",
    ]);
  });
});
