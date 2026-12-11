import { fileURLToPath } from "node:url";
import { sharedConfig } from "@infra-plane/config/vitest/shared";
import { defineConfig, mergeConfig } from "vitest/config";

// The web app imports through the `~/` alias (kept in step with tsconfig `paths`; see
// vite.config.ts for why it is not `tsconfigPaths`), and renders React
// components, so it needs a DOM and runs .tsx tests too.
export default mergeConfig(
  sharedConfig,
  defineConfig({
    resolve: { alias: { "~": fileURLToPath(new URL("./app", import.meta.url)) } },
    test: {
      include: ["test/**/*.test.{ts,tsx}"],
      environment: "happy-dom",
      setupFiles: ["./test/setup.ts"],
    },
  }),
);
