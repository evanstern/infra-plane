import { metricsSourceContract } from "@infra-plane/core/test/contract";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createHypervisorMetricsSource } from "../src/index.js";

metricsSourceContract("metrics-hypervisor over the fake hypervisor", async () => {
  const hypervisor = createFakeHypervisor({
    seed: {
      nodes: [{ name: "node-a" }, { name: "node-b", status: "offline" }],
      vms: [{ vmid: 9001, name: "demo-web", node: "node-a", status: "running" }],
    },
  });
  return {
    source: createHypervisorMetricsSource({ name: "hv-example", hypervisor }),
    fixtures: {
      up: { id: "node:node-a", name: "node-a" },
      notUp: { id: "node:node-b", name: "node-b", status: "down" },
    },
    async cleanup() {},
  };
});
