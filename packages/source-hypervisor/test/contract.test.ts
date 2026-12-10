import type { HypervisorPort } from "@infra-plane/core";
import { contextSourceContract } from "@infra-plane/core/test/contract";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createHypervisorSource } from "../src/index.js";

/** Wraps a hypervisor so that every read can be made to stall past any deadline. */
const stallable = (inner: HypervisorPort) => {
  let slow = false;
  const proxy = new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const call = () => (value as (...a: unknown[]) => unknown).apply(target, args);
        if (!slow) return call();
        return new Promise((resolve) => {
          const t = setTimeout(() => resolve(call()), 60_000);
          t.unref();
        });
      };
    },
  });
  return { proxy, setSlow: (s: boolean) => (slow = s) };
};

contextSourceContract("source-hypervisor over hypervisor-fake", async () => {
  const s = stallable(createFakeHypervisor());
  const port = createHypervisorSource(s.proxy, { uiBaseUrl: "https://ui.example.internal" });
  return {
    port,
    query: "which vms are running demo-web demo-db",
    unknownId: "vm/node-a/424242",
    makeSlow: () => s.setSlow(true),
    async cleanup() {},
  };
});
