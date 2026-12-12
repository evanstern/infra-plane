import { describe, expect, it } from "vitest";
import {
  blastRadiusSchema,
  dependenciesResponseSchema,
  dependencyEdgeSchema,
  dependencyGraphSchema,
  ERROR_CODES,
} from "../src/index.js";

const edge = {
  from: "stack:docker-example-01/shop",
  to: "stack:docker-example-01/blog",
  relation: "mounts-volume",
  origin: "discovered",
  via: "shared-data",
};

describe("dependency wire schemas", () => {
  it("accepts an edge for each entity key kind, including a runtime host", () => {
    for (const key of ["vm:9001", "node:pve-example", "host:docker-example-01", "service:shop"]) {
      expect(dependencyEdgeSchema.safeParse({ ...edge, from: key }).success).toBe(true);
    }
  });

  it.each([
    ["bad key", { from: "nope" }],
    ["bad relation", { relation: "calls" }],
    ["bad origin", { origin: "guessed" }],
    ["missing via", { via: undefined }],
  ])("refuses an edge with %s", (_n, patch) => {
    expect(dependencyEdgeSchema.safeParse({ ...edge, ...patch }).success).toBe(false);
  });

  it("parses a graph and a dependencies response", () => {
    const missing = [{ source: "runtime", reason: "not configured" }];
    const graph = {
      entities: [{ key: "vm:9001", kind: "vm", name: "example" }],
      edges: [edge],
      missing,
      readAt: "2026-12-12T10:00:00.000Z",
    };
    expect(dependencyGraphSchema.parse(graph)).toEqual(graph);
    const res = { entity: "vm:9001", needs: [edge], neededBy: [], missing };
    expect(dependenciesResponseSchema.parse(res)).toEqual(res);
  });

  it("parses a blast radius", () => {
    const radius = {
      target: "vm:9001",
      effect: "unavailable",
      entries: [
        {
          key: "host:docker-example-01",
          kind: "host",
          name: "docker-example-01",
          relation: "runs-on",
          via: null,
          hop: 1,
          sentence: "Unavailable while example restarts.",
        },
      ],
      untouched: 3,
      truncated: false,
      complete: true,
      missing: [],
      computedAt: "2026-12-12T10:00:00.000Z",
    };
    expect(blastRadiusSchema.parse(radius)).toEqual(radius);
    expect(blastRadiusSchema.safeParse({ ...radius, effect: "gone" }).success).toBe(false);
  });

  it("registers the two error codes", () => {
    expect(ERROR_CODES["dependencies.bad_entity"].status).toBe(400);
    expect(ERROR_CODES["dependencies.not_found"].status).toBe(404);
  });
});
