import { sharedConfig } from "@infra-plane/config/vitest/shared";
import { defineConfig, mergeConfig } from "vitest/config";

// The component tests render React components, so they need a DOM and run .tsx tests too.
export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      include: ["test/**/*.test.{ts,tsx}"],
      environment: "happy-dom",
      setupFiles: ["./test/setup.ts"],
    },
  }),
);
