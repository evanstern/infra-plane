import { sharedConfig } from "@infra-plane/config/vitest/shared";
import { defineConfig, mergeConfig } from "vitest/config";

// The web app imports through the `~/` alias that its tsconfig declares, and renders React
// components, so it needs a DOM and runs .tsx tests too.
export default mergeConfig(
  sharedConfig,
  defineConfig({
    resolve: { tsconfigPaths: true },
    test: {
      include: ["test/**/*.test.{ts,tsx}"],
      environment: "happy-dom",
      setupFiles: ["./test/setup.ts"],
    },
  }),
);
