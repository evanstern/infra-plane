import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createDemoDeployRunner, createFakeDeployRunner } from "../src/index.js";

const req = {
  host: "docker-example-01",
  stack: "shop",
  revision: "r2",
  previousRevision: "r1",
  kind: "deploy",
} as const;
const future = () => new Date(Date.now() + 30_000);

describe("deploy-fake", () => {
  it("records each deploy and preview request", async () => {
    const r = createFakeDeployRunner({ id: "x" });
    await r.deploy(req, () => undefined, future());
    await r.preview(req, "check-diff", future());
    expect(r.deploys).toEqual([req]);
    expect(r.previewCalls.map((c) => c.kind)).toEqual(["check-diff"]);
  });

  it("the demo runner reports no check-mode difference once a check runs at the last demo revision", async () => {
    const r = createDemoDeployRunner({ eventDelayMs: 0 });
    const at = (revision: string, previousRevision: string) => ({
      ...req,
      revision,
      previousRevision,
    });
    // A scheduled check asks at the last deployed revision (both revisions equal).
    expect(
      (await r.preview(at("shop-rev-1", "shop-rev-1"), "check-diff", future())).text,
    ).toContain("shop/web:4.2.0");
    expect((await r.preview(at("shop-rev-2", "shop-rev-2"), "check-diff", future())).text).toBe("");
    // A plan's own preview (two different revisions) keeps the scripted diff.
    expect(
      (await r.preview(at("shop-rev-2", "shop-rev-1"), "check-diff", future())).text,
    ).toContain("shop/web:4.2.0");
  });

  it("streams a half-run log while held, and finishes on release", async () => {
    const r = createFakeDeployRunner({ id: "x" });
    const seen: string[] = [];
    const release = r.hold(2);
    const done = r.deploy(req, (e) => void seen.push(e.text), future());
    await new Promise((res) => setTimeout(res, 20));
    expect(seen).toHaveLength(2);
    release();
    const result = await done;
    expect(result.outcome).toBe("succeeded");
    expect(seen.length).toBeGreaterThan(2);
  });

  it("ends failed after its first event while failing, and recovers when cleared", async () => {
    const r = createFakeDeployRunner({ id: "x" });
    r.failDeploys("boom");
    const kinds: string[] = [];
    const bad = await r.deploy(req, (e) => void kinds.push(e.kind), future());
    expect(bad.outcome).toBe("failed");
    expect(kinds.at(-1)).toBe("failed");
    r.failDeploys(null);
    expect((await r.deploy(req, () => undefined, future())).outcome).toBe("succeeded");
  });

  it("ends a run whose deadline passes mid-run as timed out", async () => {
    const r = createFakeDeployRunner({ id: "x", eventDelayMs: 15 });
    const result = await r.deploy(req, () => undefined, new Date(Date.now() + 20));
    expect(result).toMatchObject({ outcome: "failed", timedOut: true });
  });

  it("throws Unreachable while unreachable", async () => {
    const r = createFakeDeployRunner({ id: "x" });
    r.setUnreachable(true);
    const err = await r.deploy(req, () => undefined, future()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unreachable");
  });

  it("serves the demo with compose and check diffs, and fails on request", async () => {
    const ok = createDemoDeployRunner({ eventDelayMs: 0 });
    expect(ok.describe()).toEqual({
      id: "demo-runner",
      kind: "fake",
      previews: ["compose-diff", "check-diff"],
    });
    expect((await ok.preview(req, "check-diff", future())).text).toContain("shop/web");
    const bad = createDemoDeployRunner({ eventDelayMs: 0, failing: true });
    expect((await bad.deploy(req, () => undefined, future())).outcome).toBe("failed");
  });
});
