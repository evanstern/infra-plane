import { PortError } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { describe, expect, it } from "vitest";
import { createHypervisorMetricsSource } from "../src/index.js";

const future = () => new Date(Date.now() + 60_000);

describe("metrics-hypervisor", () => {
  it("maps every load sample to a host sample that names its entity", async () => {
    const hypervisor = createFakeHypervisor();
    const source = createHypervisorMetricsSource({ name: "hv-example", hypervisor });
    expect(source.kind).toBe("hypervisor");
    expect(source.name).toBe("hv-example");
    expect(source.capabilities().containers).toBe(false);
    const hosts = await source.listHosts(future());
    const load = await hypervisor.currentLoad(future());
    expect(hosts).toHaveLength(load.length);
    for (const h of hosts) expect(h.entity).toBe(h.id);
    expect(hosts.find((h) => h.entity === "vm:9001")).toMatchObject({
      name: "demo-web",
      status: "up",
      cpuPct: 20,
      memPct: 50,
    });
  });

  it("throws Unsupported when the hypervisor lacks load", async () => {
    const hypervisor = createFakeHypervisor();
    const bare = {
      ...hypervisor,
      capabilities: () => ({ ...hypervisor.capabilities(), load: false }),
    };
    const source = createHypervisorMetricsSource({ name: "hv-example", hypervisor: bare });
    await expect(source.listHosts(future())).rejects.toMatchObject({ code: "Unsupported" });
    await expect(source.listContainers(future())).rejects.toBeInstanceOf(PortError);
  });
});
