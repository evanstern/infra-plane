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

describe("iac-fake plan and apply (spec 076)", () => {
  const file = (name: string) => ({ path: `vms/${name}.tf`, content: "resource placeholder" });

  it("runs the injected hook on apply with the merged file, then counts it as applied", async () => {
    const seen: string[] = [];
    const r = createFakeIacRunner({
      id: "x",
      workspaces: [{ id: "w" }],
      onApply: (e) => {
        seen.push(...e.changes.map((c) => `${c.addr}:${c.file?.path}`));
      },
    });
    r.commit("w", "rev-1", [file("web-a")]);
    const p = await r.plan?.("w", future());
    if (p?.state !== "planned") throw new Error("not planned");
    expect(p.revision).toBe("rev-1");
    const events: string[] = [];
    const out = await r.apply?.(p.handle, future(), (e) => events.push(e.kind));
    expect(out?.state).toBe("applied");
    expect(seen).toEqual(["fake_vm.web-a:vms/web-a.tf"]);
    expect(events).toEqual(["start", "complete", "summary"]);
    expect(r.applies).toHaveLength(1);
    const again = await r.plan?.("w", future());
    if (again?.state !== "planned") throw new Error("not planned");
    expect(again.summary.changes).toEqual([]);
    expect(r.heldPlans()).toBe(1);
  });

  it("fails a plan made stale by a state change, and a hook that throws", async () => {
    const r = createFakeIacRunner({
      id: "x",
      workspaces: [{ id: "w" }],
      onApply: () => {
        throw new Error("boom");
      },
    });
    r.commit("w", "rev-1", [file("a")]);
    const p = await r.plan?.("w", future());
    if (p?.state !== "planned") throw new Error("not planned");
    r.touchState("w");
    const stale = await r.apply?.(p.handle, future());
    expect([stale?.state, stale?.state === "failed" && stale.errorWord]).toEqual([
      "failed",
      "stale",
    ]);
    const q = await r.plan?.("w", future());
    if (q?.state !== "planned") throw new Error("not planned");
    const failed = await r.apply?.(q.handle, future());
    expect(failed?.state === "failed" && failed.errorWord).toBe("exit-error");
    expect(r.applies).toEqual([]);
  });

  it("expires a saved plan", async () => {
    let t = Date.now();
    const r = createFakeIacRunner({
      id: "x",
      workspaces: [{ id: "w" }],
      planTtlMs: 1000,
      now: () => new Date(t),
    });
    r.commit("w", "rev-1", [file("a")]);
    const p = await r.plan?.("w", future());
    if (p?.state !== "planned") throw new Error("not planned");
    t += 2000;
    const out = await r.apply?.(p.handle, future());
    expect(out?.state === "failed" && out.errorWord).toBe("stale");
    expect(r.heldPlans()).toBe(0);
  });

  it("adds extra changes to a speculative plan and marks destroy risky", async () => {
    const r = createFakeIacRunner({ id: "x", workspaces: [{ id: "w" }] });
    r.setSpeculativeExtra("w", [{ addr: "example_vm.old", action: "delete" }]);
    const out = await r.speculativePlan?.("w", [file("new")], future());
    if (out?.state !== "planned") throw new Error("not planned");
    expect(out.summary.counts).toEqual({ add: 1, change: 0, destroy: 1, replace: 0 });
    expect(out.summary.risky).toBe(true);
  });

  it("tracks ancestry of revisions", async () => {
    const r = createFakeIacRunner({ id: "x", workspaces: [{ id: "w" }] });
    r.commit("w", "rev-1");
    r.commit("w", "rev-2");
    expect(await r.revision?.("w", "rev-1")).toEqual({ head: "rev-2", containsSince: true });
    expect((await r.revision?.("w", "rev-3"))?.containsSince).toBe(false);
    expect((await r.revision?.("w"))?.containsSince).toBeNull();
  });

  it("has no plan, apply or revision method when the capability is off", () => {
    const r = createFakeIacRunner({
      id: "x",
      capabilities: { plan: false, apply: false, revision: false },
      workspaces: [{ id: "w" }],
    });
    expect(r.plan).toBeUndefined();
    expect(r.apply).toBeUndefined();
    expect(r.revision).toBeUndefined();
    expect(r.describe().capabilities).toEqual({ plan: false, apply: false, revision: false });
  });
});
