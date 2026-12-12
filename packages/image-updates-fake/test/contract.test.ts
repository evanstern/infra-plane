import { imageUpdateSourceContract } from "@infra-plane/core/test/contract";
import { createDemoImageSource, createFakeImageSource } from "../src/index.js";

imageUpdateSourceContract("image-updates-fake (demo)", async () => {
  const port = createDemoImageSource("demo");
  return {
    port,
    expected: { id: "demo", adapter: "fake", proposes: true },
    expectedIds: [
      "registry.example.internal/shop/web@5.0.0",
      "registry.example.internal/mirror/caddy@2.8",
      "registry.example.internal/shop/worker@4.2.1",
    ],
    async breakSource() {
      port.failReads("unreachable");
      return async () => {
        await port.listFindings(new Date(Date.now() + 5000)).catch(() => undefined);
      };
    },
    async cleanup() {},
  };
});

imageUpdateSourceContract("image-updates-fake (empty, no proposals)", async () => ({
  port: createFakeImageSource({ id: "none", proposes: false }),
  expected: { id: "none", adapter: "fake", proposes: false },
  expectedIds: [],
  async cleanup() {},
}));
