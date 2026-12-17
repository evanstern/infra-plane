import { sandboxContract } from "@infra-plane/core/test/contract";
import { createProxmoxLxcSandbox } from "../src/index.js";
import { createFakeHost, createFakeLxcPve, NODE, TEMPLATE } from "./fixtures/fake-lxc.js";

sandboxContract("sandbox-proxmox-lxc", async () => {
  const pve = createFakeLxcPve();
  pve.programs = {
    echo: (args) => ({ exitCode: 0, stdout: args.join(" ") }),
    fail: () => ({ exitCode: 3, stderr: "nope" }),
    sleep: () => "slow",
  };
  return {
    port: createProxmoxLxcSandbox({
      client: pve,
      node: NODE,
      template: TEMPLATE,
      range: { from: 9000, to: 9009 },
      host: createFakeHost(pve),
      pollMs: 1,
      sleep: async () => {},
    }),
    spec: {
      image: "check-tools",
      cpu: 1,
      memoryMb: 512,
      diskMb: 2048,
      network: "none",
      idleSec: 600,
      labels: {},
    },
    passing: { argv: ["echo", "ok"], stdout: "ok" },
    failing: { argv: ["fail"], exitCode: 3 },
    slow: ["sleep", "60"],
    unknown: { id: "100", kind: "proxmox-lxc" },
    cleanup: async () => {},
  };
});
