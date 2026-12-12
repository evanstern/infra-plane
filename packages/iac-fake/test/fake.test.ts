import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createDemoIacRunner, createFakeIacRunner } from "../src/index.js";

const future = () => new Date(Date.now() + 30_000);

describe("iac-fake", () => {
  it("records each check and lets a test change a workspace out of band", async () => {
    const r = createFakeIacRunner({ id: "x", workspaces: [{ id: "a" }] });
    expect((await r.checkDrift("a", future())).state).toBe("in-sync");
    r.setDrift("a", [
      { addr: "example_vm.web", action: "update", attributes: ["x"], sensitive: false },
    ]);
    expect((await r.checkDrift("a", future())).state).toBe("drifted");
    r.failWorkspace("a", "timeout");
    const f = await r.checkDrift("a", future());
    expect([f.state, f.errorWord]).toEqual(["failed", "timeout"]);
    r.failWorkspace("a", null);
    r.setDrift("a", []);
    expect((await r.checkDrift("a", future())).state).toBe("in-sync");
    expect(r.checks).toEqual(["a", "a", "a", "a"]);
  });

  it("throws Unreachable while set so", async () => {
    const r = createFakeIacRunner({ id: "x", workspaces: [{ id: "a" }] });
    r.setUnreachable(true);
    await expect(r.checkDrift("a", future())).rejects.toBeInstanceOf(PortError);
  });

  it("serves a demo with one in-sync and one drifted workspace", async () => {
    const r = createDemoIacRunner();
    expect((await r.checkDrift("network", future())).state).toBe("in-sync");
    const d = await r.checkDrift("compute", future());
    expect(d.state).toBe("drifted");
    expect(d.resources[0]?.addr).toBe("example_vm.web");
  });
});
