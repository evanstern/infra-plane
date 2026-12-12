import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createDemoRuntimes, createFakeRuntime } from "../src/index.js";

const seed = () =>
  createFakeRuntime({
    name: "docker-example-01",
    kind: "fake",
    stacks: [
      { name: "web", workloads: [{ id: "a", name: "a", image: { ref: "example.internal/a:1" } }] },
    ],
    volumes: [{ name: "data", mounts: [{ workloadId: "a", path: "/data" }] }],
    networks: [{ name: "front", workloadIds: ["a"] }],
  });

describe("fake runtime control", () => {
  it("stops and starts a workload out of band", async () => {
    const rt = seed();
    rt.stopWorkload("a");
    expect((await rt.getWorkload("a"))?.state).toBe("exited");
    rt.startWorkload("a");
    expect((await rt.getWorkload("a"))?.state).toBe("running");
  });

  it("changes the image of a workload", async () => {
    const rt = seed();
    rt.changeImage("a", "example.internal/a:2", "sha256:bbb");
    expect((await rt.getWorkload("a"))?.image).toEqual({
      ref: "example.internal/a:2",
      digest: "sha256:bbb",
    });
  });

  it("makes every read throw Unreachable until restored", async () => {
    const rt = seed();
    rt.setUnreachable(true);
    expect(await rt.ping()).toBe(false);
    await expect(rt.listWorkloads()).rejects.toMatchObject({ code: "Unreachable" });
    rt.setUnreachable(false);
    expect(await rt.ping()).toBe(true);
    expect(await rt.listWorkloads()).toHaveLength(1);
  });

  it("drops a capability and refuses the call as Unsupported", async () => {
    const rt = seed();
    rt.dropCapability("restart");
    expect(rt.capabilities().restart).toBe(false);
    const err = await rt.restart("a").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unsupported");
  });

  it("reports everything as ungrouped when stacks are dropped", async () => {
    const rt = seed();
    rt.dropCapability("stacks");
    expect((await rt.listWorkloads())[0]?.stack).toBe("ungrouped");
  });

  it("records a log line for a restart", async () => {
    const rt = seed();
    await rt.restart("a");
    const lines = await rt.logs("a", { tail: 5 });
    expect(lines.at(-1)?.text).toMatch(/restart/);
  });
});

describe("demo runtimes", () => {
  it("place two hosts on the fake hypervisor's VMs with a stopped workload and no networks on one", async () => {
    const demo = createDemoRuntimes();
    expect(demo.map((d) => d.vmid)).toEqual([9001, 9002]);
    const [first, second] = demo;
    const all = await first?.runtime.listWorkloads();
    expect(all?.some((w) => w.state !== "running")).toBe(true);
    expect(first?.runtime.capabilities().networks).toBe(true);
    expect(second?.runtime.capabilities().networks).toBe(false);
    for (const d of demo) expect(d.runtime.name).toMatch(/^docker-example-0\d$/);
  });

  it("names the unit of every grouped workload, as a Compose service name would", async () => {
    const by: Record<string, string | null | undefined> = {};
    for (const d of createDemoRuntimes()) {
      for (const w of await d.runtime.listWorkloads())
        by[`${w.host}/${w.stack}/${w.name}`] = w.unit;
    }
    expect(by).toEqual({
      "docker-example-01/shop/shop-web-1": "web",
      "docker-example-01/shop/shop-worker-1": "worker",
      "docker-example-01/shop/shop-cache-1": "cache",
      "docker-example-01/proxy/proxy-edge-1": "edge",
      "docker-example-01/ungrouped/scratch-tool": null,
      "docker-example-02/metrics/metrics-prom-1": "prom",
    });
  });

  it("has two stacks on the first host that share one volume and one network (spec 055)", async () => {
    const first = createDemoRuntimes()[0]?.runtime;
    if (!first) throw new Error("no demo host");
    const stackOf = async (workloadId: string) => (await first.getWorkload(workloadId))?.stack;
    const shared = async (users: readonly string[]) =>
      new Set(await Promise.all(users.map(stackOf)));
    const volumes = await first.listVolumes();
    const assets = volumes?.find((v) => v.name === "shared_assets");
    expect(assets).toBeDefined();
    expect([...(await shared((assets?.mounts ?? []).map((m) => m.workloadId)))].sort()).toEqual([
      "proxy",
      "shop",
    ]);
    const edge = (await first.listNetworks())?.find((n) => n.name === "edge");
    expect([...(await shared(edge?.workloadIds ?? []))].sort()).toEqual(["proxy", "shop"]);
  });
});
