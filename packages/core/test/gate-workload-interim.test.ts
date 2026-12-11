// Interim (spec 044 phase 1): the gate knows the workload actions but refuses them until the
// workload family lands (T011/T012, which replace this file). See deviations.md.
import { describe, expect, it } from "vitest";
import { isGateError } from "../src/domain/plan.js";
import { makeHarness, opCaller } from "./support/harness.js";

describe("workload actions before the workload family", () => {
  it.each(["workload.restart", "workload.stop"])("%s is refused as unsupported", async (action) => {
    const h = makeHarness();
    const err = await h.gate.planChange(opCaller, { action, vmid: 101 }).catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("unsupported");
    expect(h.hv.calls).toHaveLength(0);
  });
});
