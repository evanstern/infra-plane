import { proxyRoutesContract } from "@infra-plane/core/test/contract";
import { createFakeProxy } from "../src/index.js";

proxyRoutesContract("proxy-fake", async () => {
  const port = createFakeProxy({ id: "edge-example" });
  return {
    port,
    expected: { id: "edge-example", adapter: "fake" },
    async plantForeign() {
      port.addForeign("other.yml", "keep: me\n");
      return async () => port.foreign().get("other.yml") === "keep: me\n";
    },
    async cleanup() {},
  };
});
