// Spec 056 T009: the pure helpers behind the Drift report.
import { describe, expect, it } from "vitest";
import { driftSentence, hasOnHost, stackDriftAddress } from "../app/lib/drift";
import { driftReport, finding, IMAGE_DRIFT } from "./drift-fixtures";

describe("driftSentence", () => {
  it("names both images for image-differs", () => {
    expect(driftSentence(finding())).toBe(
      "web: declared registry.example.internal/web:1.4, running registry.example.internal/web:1.5",
    );
  });

  it("says a stack running with no declaration is undeclared", () => {
    expect(
      driftSentence(finding({ kind: "undeclared", unit: null, declared: null, actual: null })),
    ).toBe("Running here and declared nowhere");
  });

  it("says unresolved variables are compared by their literal text", () => {
    const s = driftSentence(
      finding({ kind: "unresolved-variable", declared: "app:$" + "{TAG}", actual: "app:2" }),
    );
    expect(s).toContain("unresolved variable");
    expect(s).toContain("app:$" + "{TAG}");
  });

  it("has a sentence for every finding kind", () => {
    for (const kind of [
      "undeclared",
      "not-running",
      "image-differs",
      "unit-missing",
      "unit-extra",
      "host-differs",
      "on-host-differs",
      "conflicting-declarations",
      "unresolved-variable",
    ] as const) {
      expect(driftSentence(finding({ kind })).length, kind).toBeGreaterThan(5);
    }
  });
});

describe("hasOnHost", () => {
  it("is true only when some stack has an on-host column", () => {
    expect(hasOnHost(driftReport().stacks)).toBe(false);
    expect(hasOnHost([{ ...IMAGE_DRIFT, onHost: "in-sync" }])).toBe(true);
  });
});

describe("stackDriftAddress", () => {
  it("opens the stack's Changes tab", () => {
    expect(stackDriftAddress("docker-example-01", "demo-shop")).toBe(
      "/estate/stacks/docker-example-01%2Fdemo-shop/changes",
    );
  });
});
