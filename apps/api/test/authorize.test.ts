// resourceOfPath maps a request path to the entity it names (ADR-0100); spec 130 adds the baseline
// of a learned detector, which names its entity in the query.
import { describe, expect, it } from "vitest";
import { resourceOfPath } from "../src/auth/authorize.js";

describe("resourceOfPath", () => {
  it("maps a learned detector's baseline to the entity the caller names", () => {
    expect(
      resourceOfPath(
        "/alerts/detectors/demo-learned/baseline",
        new URLSearchParams("entity=vm:9002"),
      ),
    ).toBe("vm:9002");
  });

  it("leaves the baseline of a detector with no entity, and other detector paths, to the estate", () => {
    expect(
      resourceOfPath("/alerts/detectors/demo-learned/baseline", new URLSearchParams()),
    ).toBeNull();
    expect(resourceOfPath("/alerts/detectors", new URLSearchParams("entity=vm:9002"))).toBeNull();
    expect(resourceOfPath("/alerts/settings", new URLSearchParams("entity=vm:9002"))).toBeNull();
  });

  it("keeps the earlier mappings", () => {
    expect(resourceOfPath("/vms/9001/metrics", new URLSearchParams())).toBe("vm:9001");
    expect(resourceOfPath("/dependencies", new URLSearchParams("entity=vm:9001"))).toBe("vm:9001");
  });
});
